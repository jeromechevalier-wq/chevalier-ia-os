-- 243 : un NUMÉRO DE BON DE LIVRAISON ou une PLAQUE DE CAMION rangé dans la colonne référence n'est pas une référence (27/12/2026). PLAN : PAS ENCORE INSTALLÉE.
-- Installation SEULE, par son fichier : essai à blanc montré (scripts/243-essai.sql), sauvegarde avant, répétition à blanc, une transaction, comptages avant et après identiques.
-- MODIFIE DES DONNÉES EXISTANTES : NON. Aucune ligne n'est déplacée, aucune fiche modifiée, aucune vue redéfinie. Elle écrit seulement dans sa table neuve (et au journal).
-- MAIS CE QUI S'AFFICHE PEUT CHANGER dès l'installation (voir « À SAVOIR » plus bas).
--
-- LE DÉFAUT : un numéro de bon rangé en référence change à chaque livraison, donc une fiche article neuve par bon (article_pour_ligne, 005 puis 073 : la fiche est celle de la référence).
-- LA RÈGLE (reference_utile : les deux cas de 073, mot pour mot, puis deux cas neufs) : la référence ne compte pas non plus, et la ligne se groupe par désignation et unité, quand
--   c. normalisée, elle est ÉGALE au numéro d'un bon cité (4 caractères au moins) par une facture DU MÊME FOURNISSEUR (table achats_bons_cites, figée) ; ou
--   d. elle a la forme d'une plaque (deux lettres, trois chiffres, deux lettres) ET le fournisseur est déclaré « imprime des plaques » (éteint pour tous à l'installation).
-- Sauf si une fiche de ce fournisseur à cette référence est « vraie référence » ou « laissée telle quelle » (073) : elle reste une référence.
-- La ligne garde toujours sa référence lue. La preuve « référence qui CONTIENT le numéro du bon » n'est pas automatique (liste « à regarder », plus tard).
--
-- À SAVOIR AVANT D'INSTALLER : aucune donnée ne bouge à l'installation, MAIS reference_utile est appelée EN DIRECT, à chaque lecture, par :
--   les vues v_lignes_prix_reference et v_avoirs_envisageables (229) : une ligne PAS ENCORE RELIÉE est rapprochée d'une autre fiche dès l'installation
--   (des lignes « à négocier » ou des avoirs envisageables peuvent apparaître, disparaître ou changer tout de suite) ;
--   la mémoire des catégories (190) : la clé d'une référence écartée devient celle de la désignation.
-- Et une ligne déjà reliée à une fiche « numéro de bon » change de fiche la prochaine fois qu'elle est reliée de nouveau (acceptation, relecture, correction, réouverture).
-- scripts/243-essai.sql (partie 6, sur une copie) montre tout cela, et se rejoue après.
--
-- Le fournisseur d'un bon LU n'est pas rangé : il est demandé à fournisseur_facture_ia (104) au moment de la question, il peut changer dans la vie d'une facture.
-- Les bons sont notés par UN déclencheur sur factures_scans (toutes les voies d'arrivée y passent, en ajout seul). L'arrivée d'une facture n'échoue JAMAIS à cause de cette table.
--
-- Gestes du propriétaire (compte propriétaire, une transaction, app.espace_id posé, accord et sauvegarde avant sur une vraie base) :
--   allumer les plaques d'un fournisseur : select public.regler_fournisseur_a_plaques('<fournisseur>', true, 'migration');   (false pour éteindre)
--   « c'est une vraie référence »       : select public.declarer_vraie_reference('<fournisseur>', '<code>', 'migration');   (073 ; il faut une fiche à cette référence)
--
-- MIGRATIONS DEMANDÉES (refus clair sinon) : 073, 104 et 114. Rejouable. APRÈS UN REJEU DE 073 OU DE scripts/073-revenir.sql : REJOUER 243 (ils remettent l'ancienne règle
-- sans prévenir). APRÈS UN REJEU DE 007 (droits) : REJOUER 243. scripts/073-revenir.sql appelle article_pour_ligne : rien à y changer.
-- Retour arrière : scripts/243-revenir.sql (reference_utile redevient celle de 073 ; la table et la colonne restent, sans effet).
-- Absent chez les clients de la plateforme (pas de base de données). Prouvée par le test 243_reference_bon_ou_plaque.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.declarer_vraie_reference(uuid, text, text)') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null
     or to_regprocedure('public.relier_lignes_arrivee(uuid, text)') is null or to_regclass('public.factures_scans') is null then
    raise exception '243 demande les migrations 073 (références), 104 (fournisseur d''une facture) et 114 (lignes reliées à l''arrivée)';
  end if;
end $$;

-- Verrou du journal pris d'abord, comme 139, 157 et 233.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. La table des bons cités (ajout seul : on marque « défait », on n'efface pas)
create table if not exists public.achats_bons_cites (
  id uuid primary key default gen_random_uuid(),
  origine text not null default 'analyse',          -- analyse (lu sur une facture) | proprietaire (dit par le propriétaire : plus tard)
  facture_id uuid,                                  -- origine analyse : la facture qui cite le bon
  fournisseur_id uuid,                              -- origine proprietaire : le fournisseur de la référence écartée
  numero text not null,                             -- le numéro tel qu'il est lu
  cle text not null,                                -- normaliser_reference(numero)
  defait_le timestamptz                             -- une ligne défaite n'écarte plus rien
);
select public.poser_socle('achats_bons_cites');
alter table public.achats_bons_cites drop constraint if exists achats_bons_cites_facture_fk;
alter table public.achats_bons_cites add constraint achats_bons_cites_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.achats_bons_cites drop constraint if exists achats_bons_cites_fournisseur_fk;
alter table public.achats_bons_cites add constraint achats_bons_cites_fournisseur_fk foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
select public.poser_contrainte_liste('achats_bons_cites', 'achats_bons_cites_origine_liste', 'origine = any (array[''analyse'', ''proprietaire''])');
select public.poser_contrainte_liste('achats_bons_cites', 'achats_bons_cites_forme',
  '(origine = ''analyse'' and facture_id is not null and fournisseur_id is null) or (origine = ''proprietaire'' and fournisseur_id is not null and facture_id is null)');
select public.poser_contrainte_liste('achats_bons_cites', 'achats_bons_cites_cle_format', 'char_length(cle) between (case when origine = ''analyse'' then 4 else 1 end) and 200 and cle ~ ''^[A-Z0-9]+$'' and char_length(numero) between 1 and 200');
create unique index if not exists achats_bons_cites_lu_unique on public.achats_bons_cites (espace_id, facture_id, cle) where origine = 'analyse';
create unique index if not exists achats_bons_cites_dit_unique on public.achats_bons_cites (espace_id, fournisseur_id, cle) where origine = 'proprietaire' and defait_le is null;
create index if not exists achats_bons_cites_cle_idx on public.achats_bons_cites (espace_id, cle);
comment on table public.achats_bons_cites is 'Les numéros de bons de livraison déjà cités, figés : une référence égale à l''un d''eux, chez le même fournisseur, ne désigne pas un produit. Ajout seul.';
comment on column public.achats_bons_cites.origine is 'D''où vient la ligne : analyse (le bon lu sur une facture) ou proprietaire (dit par le propriétaire).';
comment on column public.achats_bons_cites.facture_id is 'La facture qui cite le bon (origine analyse) ; vide sinon.';
comment on column public.achats_bons_cites.fournisseur_id is 'Le fournisseur (origine proprietaire seulement ; pour un bon lu, il se demande à la facture au moment de la question).';
comment on column public.achats_bons_cites.numero is 'Le numéro tel qu''il a été lu.';
comment on column public.achats_bons_cites.cle is 'Le numéro comparé : majuscules, sans accents ni signes ; 4 caractères au moins pour un bon lu.';
comment on column public.achats_bons_cites.defait_le is 'Quand la ligne a été défaite (elle n''écarte plus rien) ; vide sinon.';

-- Une ligne ne se modifie pas, sauf la marque « défait », posée une fois.
create or replace function public.achats_bons_cites_fige() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if old.defait_le is not null or (to_jsonb(new) - array['defait_le', 'modifie_le', 'modifie_par', 'par_ou']) is distinct from (to_jsonb(old) - array['defait_le', 'modifie_le', 'modifie_par', 'par_ou']) then
    raise exception 'Un bon cité ne se modifie pas : on le marque seulement « défait », une fois' using errcode = 'P0001', detail = 'ajout_seul';
  end if;
  return new;
end $$;
drop trigger if exists ba_achats_bons_cites_fige on public.achats_bons_cites;
create trigger ba_achats_bons_cites_fige before update on public.achats_bons_cites for each row execute function public.achats_bons_cites_fige();

-- ------------------------------------------------------------------ 2. Noter les bons d'une analyse, dès qu'elle est écrite
create or replace function public.noter_bons_cites(p_facture_id uuid, p_extraction jsonb) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer := 0;
begin
  if p_facture_id is null or jsonb_typeof(p_extraction -> 'bons') is distinct from 'array' then return 0; end if;
  insert into public.achats_bons_cites (facture_id, numero, cle)
  select distinct on (x.cle) p_facture_id, x.numero, x.cle
    from (select left(btrim(b.v ->> 'numero'), 200) as numero, public.normaliser_reference(left(btrim(b.v ->> 'numero'), 200)) as cle
            from jsonb_array_elements(p_extraction -> 'bons') b(v) where jsonb_typeof(b.v) = 'object') x
   where char_length(x.cle) between 4 and 200
   order by x.cle, x.numero
  on conflict do nothing;
  get diagnostics v_n = row_count;
  return v_n;
end $$;
comment on function public.noter_bons_cites(uuid, jsonb) is 'Note les numéros de bons d''une analyse de facture (4 caractères au moins). Rend le nombre de numéros neufs.';

create or replace function public.factures_scans_bons_cites() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  -- Protégé : l'arrivée d'une facture n'échoue jamais à cause de la table des bons cités.
  begin
    perform public.noter_bons_cites(new.facture_id, new.extraction);
  exception when serialization_failure or deadlock_detected then raise;
    when others then raise warning 'Bons cités : la facture est enregistrée, ses numéros de bons n''ont pas été notés (%)', sqlstate;
  end;
  return null;
end $$;
drop trigger if exists zz_factures_scans_bons_cites on public.factures_scans;
create trigger zz_factures_scans_bons_cites after insert on public.factures_scans for each row execute function public.factures_scans_bons_cites();

-- ------------------------------------------------------------------ 3. Les fournisseurs qui impriment des plaques (éteint pour tous)
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.fournisseurs'::regclass and attname = 'imprime_des_plaques' and not attisdropped) then
    perform set_config('lock_timeout', '5s', true);
    alter table public.fournisseurs add column imprime_des_plaques boolean not null default false;
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.fournisseurs'::regclass and tgname = 'ac_cle_metier_plaques') then
    create trigger ac_cle_metier_plaques before update on public.fournisseurs
      for each row execute function public.cle_metier_garde('toujours', 'imprime_des_plaques');
  end if;
end $$;
comment on column public.fournisseurs.imprime_des_plaques is 'Ce fournisseur imprime des plaques de camion dans la colonne référence : une référence en forme de plaque n''y désigne pas un produit. Posé par le propriétaire après avoir regardé ses lignes.';

create or replace function public.regler_fournisseur_a_plaques(p_four uuid, p_imprime boolean, p_qui text) returns boolean
language plpgsql
set search_path = public, pg_temp as $$
declare v_avant boolean; v_qui_avant text := coalesce(current_setting('app.utilisateur', true), '');
begin
  if coalesce(current_setting('app.espace_id', true), '') = '' then
    raise exception 'Plaques : poser d''abord l''espace (set_config(''app.espace_id'', ''<espace>'', false))' using errcode = 'P0001', detail = 'espace_obligatoire';
  end if;
  if p_imprime is null or char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Plaques : la réponse (vrai ou faux) et l''identité (qui) sont obligatoires';
  end if;
  select f.imprime_des_plaques into v_avant from public.fournisseurs f where f.id = p_four for update;
  if not found then raise exception 'Plaques : fournisseur introuvable' using errcode = 'P0001', detail = 'fournisseur_introuvable'; end if;
  if v_avant = p_imprime then return false; end if;
  perform set_config('app.utilisateur', 'migration', true);   -- le cadenas des clés métier (020)
  update public.fournisseurs set imprime_des_plaques = p_imprime where id = p_four;
  perform public.journaliser_modification('fournisseurs', p_four, 'modification', p_qui, null,
    jsonb_build_object('imprime_des_plaques', v_avant), jsonb_build_object('motif', 'plaques', 'imprime_des_plaques', p_imprime));
  perform set_config('app.utilisateur', v_qui_avant, true);
  return true;
end $$;
comment on function public.regler_fournisseur_a_plaques(uuid, boolean, text) is 'Geste du propriétaire : allumer ou éteindre « ce fournisseur imprime des plaques ». Rend vrai si quelque chose a changé.';

-- ------------------------------------------------------------------ 4. La règle : les deux cas de 073 mot pour mot, puis le bon cité et la plaque
create or replace function public.reference_utile(p_four uuid, p_ref text, p_designation_normalisee text) returns text
language sql stable parallel safe
set search_path = public, pg_temp as $$
  select case
    when r is null then null
    when exists (select 1 from public.articles_fournisseur a where a.fournisseur_id = p_four and a.code_fourre_tout = r) then null
    when r ~ '^[0-9]{1,2}$'
         and not exists (select 1 from public.articles_fournisseur a
           where a.fournisseur_id = p_four and a.reference_normalisee = r
             and (a.designation_normalisee = p_designation_normalisee or a.vraie_reference or a.laisse_tel_quel))
         and not exists (select 1 from public.fournisseurs f where f.id = p_four and r = any (f.codes_courts_vrais)) then null
    when (exists (select 1 from public.achats_bons_cites b
                   where b.cle = r and b.defait_le is null
                     and case when b.origine = 'analyse' then public.fournisseur_facture_ia(b.facture_id) = p_four else b.fournisseur_id = p_four end)
          or (r ~ '^[A-Z]{2}[0-9]{3}[A-Z]{2}$' and exists (select 1 from public.fournisseurs f where f.id = p_four and f.imprime_des_plaques)))
         and not exists (select 1 from public.articles_fournisseur a
           where a.fournisseur_id = p_four and a.reference_normalisee = r and (a.vraie_reference or a.laisse_tel_quel)) then null
    else r end
  -- « offset 0 » : sans lui, la comparaison du numéro est recalculée pour CHAQUE bon de la table, sans index (4 ms par appel au lieu de quelques centièmes, mesuré sur 2000 bons).
  from (select public.normaliser_reference(p_ref) as r offset 0) x
$$;

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage)
revoke all on public.achats_bons_cites from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
-- Lire : tout rôle qui arrive à reference_utile (directement, par une vue ou par une fonction). Écrire (ajout seul) : tout rôle qui insère un scan.
grant select on public.achats_bons_cites to porte, robot_reflets, indicateurs;   -- robot_lecture n'appelle pas reference_utile : il ajoute seulement
-- Par COLONNES : un rôle qui n'est pas le propriétaire ne note qu'un bon lu. Il ne choisit ni l'origine (« proprietaire » : dit par le propriétaire seul) ni « défait ».
grant insert (facture_id, numero, cle) on public.achats_bons_cites to porte, robot_reflets, robot_lecture;
revoke all on function public.noter_bons_cites(uuid, jsonb), public.factures_scans_bons_cites(), public.achats_bons_cites_fige()
  from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.noter_bons_cites(uuid, jsonb) to porte, robot_reflets, robot_lecture;
-- La comparaison des numéros (002, texte pur) : le robot de lecture insère des scans et ne l'avait pas.
grant execute on function public.normaliser_reference(text) to robot_lecture;
revoke all on function public.regler_fournisseur_a_plaques(uuid, boolean, text) from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
revoke all on function public.reference_utile(uuid, text, text) from public;
grant execute on function public.reference_utile(uuid, text, text) to porte, robot_reflets, indicateurs;
grant execute on function public.fournisseur_facture_ia(uuid) to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 6. Registre et mode d'emploi, puis les bons DÉJÀ en base (la table neuve seulement)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('achats_bons_cites', 'source', null, null, false, 'Les numéros de bons de livraison cités par les factures (et, plus tard, les références écartées par le propriétaire). Sert à ne pas prendre un numéro de bon pour une référence.',
   'Unicités partielles (facture et numéro pour un bon lu ; fournisseur et numéro pour un bon dit) ; une ligne défaite reste.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier, archive_le = null;
select public.poser_liste_tables_journal();
do $$ begin
  perform public.poser_listes_socle('achats_bons_cites'); perform public.poser_par_ou('achats_bons_cites'); perform public.poser_id_fige('achats_bons_cites');
end $$;
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Ces lignes s''écrivent toutes seules à la lecture d''une facture qui cite des bons de livraison.'
 where objet = 'achats_bons_cites' and espace_id = public.espace_courant();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'achats_bons_cites', c, 'saisi', 'non', 'Écrit tout seul à la lecture d''une facture : il ne se modifie pas.', true
  from unnest(array['origine', 'facture_id', 'fournisseur_id', 'numero', 'cle', 'defait_le', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
values ('fournisseurs', 'imprime_des_plaques', 'saisi', 'non', 'lu_sur_facture', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

-- Les bons des analyses déjà en base, un espace à la fois (la sécurité par ligne vaut aussi pour le propriétaire). Rejouable : rien n'est noté deux fois.
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform public.noter_bons_cites(s.facture_id, s.extraction) from public.factures_scans s
     where s.espace_id = v_e and jsonb_typeof(s.extraction -> 'bons') = 'array';
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
