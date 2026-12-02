-- 020 : les clés métier sous cadenas (Achats, PR A17, décisions de Jérôme du 28/11/2026). Noms génériques (décision A19) : cle_metier_garde,
-- ac_cle_metier, controle_cles_metier, colonnes cle_metier et raison_sans_cle_metier. Le mécanisme vit dans le socle (décision A20) : tout
-- module peut cadenasser une clé en posant UN déclencheur.
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste séparé, fait APRÈS la fusion de la PR, avec n8n arrêté).
--
-- Ligne A17 de Jérôme (28/11/2026) : « cadenas dans la BASE (mode d'emploi + refus d'écriture) sur toutes les clés métiers : SIREN (déjà fait),
-- SIRET des agences et code des chantiers une fois remplis, référence / désignation / unité / fournisseur d'un article du fournisseur (lus
-- sur la facture). Le nom d'un article de référence reste modifiable (étiquette choisie, pas une clé métier ; la base refuse les doublons). »
-- REPORTÉ APRÈS LA PR 7b (chantiers → projets) : la clé « code » des chantiers. La table chantiers reste SANS clé ni raison ici : elle est la
-- seule ligne « en attente » du contrôle (test 22).
--
-- Ce que fait ce fichier :
--   1. cle_metier_garde() : UNE fonction de déclencheur générique (avant modification). Arguments : le mode (« toujours » ou « tant_que_vide »),
--      puis les colonnes. Une colonne qui change (ou, en « tant_que_vide », une colonne déjà remplie qui change) est refusée :
--      P0001, detail « cle_metier_figee », hint « <table>.<colonne> » (pour le journal du serveur, jamais montré à la personne).
--      Seule exception : une migration (app.utilisateur = 'migration') jouée par le compte propriétaire, jamais sous le rôle porte,
--      robot_reflets ou indicateurs (la PR 7b pourra réécrire ; une requête qui se dirait « migration » ne passe pas).
--   2. Les déclencheurs ac_cle_metier : agences (SIRET, une fois rempli), articles des fournisseurs (fournisseur, référence, désignation, unité,
--      toujours), entreprises (SIREN, une fois rempli : en double de fournisseurs_garde de 002, voulu ; l'ancienne garde reste).
--      Par ordre alphabétique, ac_cle_metier passe AVANT etablissements_garde et fournisseurs_garde (sans conséquence).
--   3. Le registre : chaque table a sa clé métier (cle_metier) OU la raison écrite de ne pas en avoir (raison_sans_cle_metier).
--   4. controle_cles_metier() : rend chaque table du registre sans clé ni raison, et chaque clé déclarée sans déclencheur qui la verrouille.
--      Vide = tout va bien. Le robot du mois l'appellera dans chaque maison (pas codé ici, voir .github/A-FAIRE.md).
--   5. Le mode d'emploi : ces champs sont dits « tant_que_vide » (SIRET) ou « non » (article du fournisseur), avec leur phrase.
-- Aucune ligne d'un espace n'est réécrite : registre_tables et mode_emploi_champs sont des tables de STRUCTURE (écrites dans l'espace modèle depuis 050).
--
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-019), en une transaction
-- (psql -1, lock_timeout=5s), APRÈS 018 et 019. Verrous pris d'ABORD, journal en premier : journal_modifications en AccessExclusive (toute
-- écriture de n8n attend la fin) ; à la 1re application, etablissements_fournisseur, articles_fournisseur et fournisseurs en ShareRowExclusive
-- (les lectures passent) ; registre_tables reçoit ses deux colonnes (AccessExclusive, table de structure que n8n ne lit pas).
-- Au rejeu : seulement journal_modifications ; les déclencheurs et colonnes déjà posés ne sont pas refaits (un « drop trigger » prendrait un
-- verrou AccessExclusive sur les tables des Achats). Si n8n écrit à cet instant, 020 attend 5 s puis s'annule sans rien appliquer : on relance.
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.ibans_faux') is null then
    raise exception '020 demande la migration 019';
  end if;
  if to_regclass('public.articles_vente_composants') is null then
    raise exception '020 demande la migration 018';
  end if;
end $$;

-- Les verrous d'abord, sans rien tenir d'autre (le journal en premier). Dans un bloc « do » : tester.js joue sans transaction.
do $$ begin
  lock table public.journal_modifications in access exclusive mode;
  if to_regprocedure('public.controle_cles_metier()') is null then
    lock table public.etablissements_fournisseur, public.articles_fournisseur, public.fournisseurs in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La garde générique
-- Comparaison par to_jsonb (aucun SQL dynamique sur les valeurs). Une colonne inconnue est une erreur de construction (refus, jamais un oubli
-- silencieux). « Vide » = null ou texte blanc.
create or replace function public.cle_metier_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_mode text := tg_argv[0];
  v_avant jsonb := to_jsonb(old);
  v_apres jsonb := to_jsonb(new);
  v_col text;
  i int;
begin
  if v_mode is null or v_mode not in ('toujours', 'tant_que_vide') or tg_nargs < 2 then
    raise exception 'Le cadenas de ce champ est mal posé.' using errcode = 'P0001', detail = 'cle_metier_mal_posee';
  end if;
  -- Une migration jouée par le compte propriétaire peut réécrire (la PR 7b) ; jamais sous un rôle de requête (porte, robots, Pilotage).
  if coalesce(current_setting('app.utilisateur', true), '') = 'migration'
     and current_user::text not in ('porte', 'robot_reflets', 'indicateurs') then
    return new;
  end if;
  for i in 1 .. tg_nargs - 1 loop
    v_col := tg_argv[i];
    if not (v_avant ? v_col) then
      raise exception 'Le cadenas de ce champ est mal posé.' using errcode = 'P0001', detail = 'cle_metier_mal_posee';
    end if;
    if v_mode = 'tant_que_vide' and (jsonb_typeof(v_avant -> v_col) = 'null' or btrim(coalesce(v_avant ->> v_col, '')) = '') then
      continue;   -- encore vide : se remplit une fois
    end if;
    if (v_avant -> v_col) is distinct from (v_apres -> v_col) then
      raise exception 'Ce champ ne change plus après sa création.'
        using errcode = 'P0001', detail = 'cle_metier_figee', hint = tg_table_name || '.' || v_col;
    end if;
  end loop;
  return new;
end $$;

-- ------------------------------------------------------------------ 2. Les déclencheurs (créés seulement s'ils manquent)
do $$ begin
  if not exists (select 1 from pg_trigger where tgrelid = 'public.etablissements_fournisseur'::regclass and tgname = 'ac_cle_metier') then
    create trigger ac_cle_metier before update on public.etablissements_fournisseur
      for each row execute function public.cle_metier_garde('tant_que_vide', 'siret');
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.articles_fournisseur'::regclass and tgname = 'ac_cle_metier') then
    create trigger ac_cle_metier before update on public.articles_fournisseur
      for each row execute function public.cle_metier_garde('toujours', 'fournisseur_id', 'reference', 'designation', 'unite');
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.fournisseurs'::regclass and tgname = 'ac_cle_metier') then
    create trigger ac_cle_metier before update on public.fournisseurs
      for each row execute function public.cle_metier_garde('tant_que_vide', 'siren');
  end if;
  -- PAS chantiers : reporté après la PR 7b (clé « code »).
end $$;

-- ------------------------------------------------------------------ 3. Le registre : une clé métier, ou la raison de ne pas en avoir
do $$ begin
  if not exists (select 1 from pg_attribute where attrelid = 'public.registre_tables'::regclass and attname = 'cle_metier' and not attisdropped) then
    alter table public.registre_tables add column cle_metier text[];
  end if;
  if not exists (select 1 from pg_attribute where attrelid = 'public.registre_tables'::regclass and attname = 'raison_sans_cle_metier' and not attisdropped) then
    alter table public.registre_tables add column raison_sans_cle_metier text;
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.registre_tables'::regclass and conname = 'registre_cle_ou_raison') then
    alter table public.registre_tables add constraint registre_cle_ou_raison check (
      (cle_metier is null or (cardinality(cle_metier) > 0 and raison_sans_cle_metier is null))
      and (raison_sans_cle_metier is null or char_length(btrim(raison_sans_cle_metier)) >= 10));
  end if;
end $$;

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- Écrit à chaque passage (rejouable). Une table qui n'existe pas encore dans cette base est simplement absente du registre (rien n'est ajouté ici).
update public.registre_tables t set cle_metier = x.cle, raison_sans_cle_metier = x.raison
  from (values
    ('fournisseurs',                array['siren'], null),
    ('etablissements_fournisseur',  array['siret'], null),
    ('articles_fournisseur',        array['fournisseur_id', 'reference', 'designation', 'unite'], null),
    ('articles_reference',          null, 'Le nom se renomme (renommer_reference) : étiquette choisie, la base refuse les doublons ; l''identifiant fait foi.'),
    ('journal_modifications',       null, 'Journal en ajout seul : aucune ligne ne se modifie.'),
    ('registre_tables',             null, 'Structure de la base : elle change seulement par une migration (aucun rôle ne l''écrit).'),
    ('mode_emploi_objets',          null, 'Structure de la base : elle change seulement par une migration (aucun rôle ne l''écrit).'),
    ('mode_emploi_champs',          null, 'Structure de la base : elle change seulement par une migration (aucun rôle ne l''écrit).'),
    ('factures_identite',           null, 'Identité figée par la décision (004) ; avant la décision, la base la recale sur la dernière lecture (règle 20).'),
    ('factures_decisions',          null, 'Ajout seul : aucune ligne ne se modifie (rouvrir = nouvelle décision).'),
    ('factures_corrections',        null, 'Ajout seul : aucune ligne ne se modifie (une nouvelle correction s''ajoute).'),
    ('lignes_facture_articles',     null, 'Lien d''une ligne vers l''article : l''ancien lien est archivé, un nouveau lien est ajouté.'),
    ('ibans_confirmes',             null, 'Un IBAN vérifié ne se modifie pas (ibans_confirmes_garde) : on retire la vérification, puis on en ajoute une autre.'),
    ('ibans_faux',                  null, 'Ajout seul : aucune ligne ne se modifie.'),
    ('rapprochements_articles_tous', null, 'Lien article → référence : un lien défait est archivé, un nouveau lien est ajouté.'),
    ('suggestions_refusees_tous',   null, 'Suggestion refusée par une personne : archivée quand on la reprend ; aucune clé saisie.'),
    ('suggestions_tentees',         null, 'Compteur des passages de l''IA, tenu par la base : aucune clé saisie.'),
    ('favoris',                     null, 'Étoile d''une personne : on la pose ou on la retire ; aucune clé saisie.'),
    ('favoris_os',                  null, 'Étoile d''une personne : on la pose ou on la retire ; aucune clé saisie.'),
    ('tickets_n8n',                 null, 'Ticket d''une minute posé par la base : personne ne le saisit.'),
    ('tickets_n8n_demandes',        null, 'Compteur anti-abus tenu par la base : personne ne le saisit.'),
    ('courriels_recus',             null, 'Reflet en ajout seul (règle 15) : la clé de la source (source_nom, source_ref) ne se modifie pas.'),
    ('couts_ia',                    null, 'Reflet en ajout seul (règle 15) : la clé de la source (source_nom, source_ref) ne se modifie pas.'),
    ('n8n_executions',              null, 'Reflet en ajout seul (règle 15) : la clé de la source (source_nom, source_ref) ne se modifie pas.'),
    ('openrouter_cles_releves',     null, 'Reflet en ajout seul (règle 15) : la clé de la source (source_nom, source_ref) ne se modifie pas.'),
    ('factures_scans',              null, 'Reflet en ajout seul (règle 15) : la clé de la source (source_nom, source_ref) ne se modifie pas.'),
    ('lignes_facture_lues',         null, 'Reflet en ajout seul (règle 15) : la clé de la source (source_nom, source_ref) ne se modifie pas.'),
    ('familles_articles',           null, 'Une famille se renomme (étiquette choisie) ; l''identifiant fait foi.'),
    ('articles_vente',              null, 'Catalogue de vente : le libellé et le code se modifient par l''écran du catalogue (la base refuse les doublons de code) ; l''identifiant fait foi.'),
    ('articles_vente_composants',   null, 'Lien article composé → composant : retirer = désactiver ; l''identifiant fait foi.'),
    ('articles_vente_references',   null, 'Lien article de vente → article de référence : retirer = désactiver ; l''identifiant fait foi.'),
    ('devis',                       null, 'Le numéro est posé par la base à la finalisation ; ensuite le devis est figé par ses propres gardes (017).'),
    ('devis_sections',              null, 'Contenu d''un devis : figé avec lui à la finalisation (017) ; l''identifiant fait foi.'),
    ('devis_lignes',                null, 'Contenu d''un devis : figé avec lui à la finalisation (017) ; l''identifiant fait foi.'),
    ('devis_figes',                 null, 'Photo du devis en ajout seul : aucune ligne ne se modifie.'),
    ('devis_pdf',                   null, 'État technique du PDF d''une version de devis : aucune clé saisie ; l''identifiant fait foi.'),
    ('devis_compteurs',             null, 'Compteurs des numéros posés par la base (ils ne reculent jamais) : personne ne les saisit.')
    -- chantiers : EN ATTENTE (clé « code » après la PR 7b) ; ne rien écrire ici.
  ) as x(nom_table, cle, raison)
 where t.nom_table = x.nom_table
   and (t.cle_metier is distinct from x.cle or t.raison_sans_cle_metier is distinct from x.raison);

-- ------------------------------------------------------------------ 4. Le contrôle
-- Une table « sans clé ni raison » ; une clé déclarée dont une colonne n'est couverte par aucun déclencheur ac_cle_metier actif
-- (avant modification, ligne par ligne, fonction cle_metier_garde, mode connu). Vide = tout va bien.
-- 050 : le contrôle lit le registre de L'ESPACE POSÉ ; sans espace, il refuse (« Espace inconnu ») au lieu de rendre une liste vide.
create or replace function public.controle_cles_metier() returns table(table_nom text, probleme text)
language sql stable
set search_path = public, pg_temp as $$
  with gardes as (
    select c.relname::text as nom, string_to_array(encode(g.tgargs, 'escape'), '\000') as args
      from pg_trigger g
      join pg_class c on c.oid = g.tgrelid and c.relnamespace = 'public'::regnamespace
      join pg_proc p on p.oid = g.tgfoid and p.proname = 'cle_metier_garde' and p.pronamespace = 'public'::regnamespace
     where g.tgname = 'ac_cle_metier' and g.tgenabled <> 'D'
       and (g.tgtype & 1) = 1 and (g.tgtype & 2) = 2 and (g.tgtype & 16) = 16
  )
  select t.nom_table::text, 'ni clé métier ni raison écrite'::text
    from public.registre_tables t
   where t.espace_id = public.espace_obligatoire() and coalesce(cardinality(t.cle_metier), 0) = 0 and char_length(btrim(coalesce(t.raison_sans_cle_metier, ''))) = 0
  union all
  select t.nom_table::text, 'clé métier sans cadenas : ' || col
    from public.registre_tables t, unnest(t.cle_metier) col
   where t.espace_id = public.espace_obligatoire() and not exists (select 1 from gardes g where g.nom = t.nom_table and g.args[1] in ('toujours', 'tant_que_vide')
                                              and col = any (g.args[2:cardinality(g.args)]))
  order by 1, 2
$$;

-- ------------------------------------------------------------------ 5. Droits (posés ici : 020 se joue seule)
do $$
declare f text;
begin
  foreach f in array array['cle_metier_garde()', 'controle_cles_metier()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Le mode d'emploi
-- Les deux colonnes nouvelles du registre (structure : « non »), puis les cas écrits à la main (comme pg_temp.cas de 013, qui n'existe que
-- dans la séance de 013 : celle-ci reçoit le TEXTE de la phrase, écrit ici une seule fois ; 013 n'est pas modifiée).
select public.remplir_mode_emploi();

create or replace function pg_temp.cas_020(p_objet text, p_champ text, p_categorie text, p_modifiable text, p_phrase text) returns void
language sql as $$
  insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
  values (p_objet, p_champ, p_categorie, p_modifiable, case when p_modifiable = 'oui' then null else p_phrase end, true)
  on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas,
    ecrit_a_la_main = true;
$$;

-- siret_connu
select pg_temp.cas_020('etablissements_fournisseur', 'siret', 'saisi', 'tant_que_vide',
         'Le SIRET d''une agence se remplit une fois ; ensuite il ne change plus.');
-- cle_article_fournisseur
select pg_temp.cas_020('articles_fournisseur', c, 'lu_sur_facture', 'non',
         'La référence, la désignation et l''unité viennent des factures du fournisseur : elles ne se modifient pas.')
  from unnest(array['fournisseur_id', 'reference', 'designation', 'unite']) c;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
