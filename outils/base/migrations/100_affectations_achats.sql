-- 100 : AFFECTER UNE FACTURE (PR AF1 : la base et les portes, sans écran, sans outil d'assistant, sans appel à une IA).
-- Pour chaque facture, la base range la réponse à deux questions : « Où ? » (un chantier, Stock, Aucun chantier, ou un partage) et « Quoi ? » (une des huit catégories),
-- à trois niveaux : toute la facture, un bon de livraison (BL, clé = son numéro), une ligne (clé = l'identifiant de la ligne en cours). Une ligne se partage en QUANTITÉS
-- (chantier A, chantier B, Stock…), la facture en POURCENTAGES. Ce qui n'est pas posé sur un endroit est REPRIS d'au-dessus (la ligne, sinon son bon, sinon la facture) :
-- c'est la vue v_affectation_lignes qui le calcule, écrite UNE fois pour l'écran, l'assistant et les chiffres (calcul compliqué annoncé à Jérôme et accepté le 15/12/2026).
-- PLAN : pas encore installée. Installation SEULE, par son fichier : sauvegarde avant, répétition à blanc, une transaction, accord de Jérôme, maison pilote prévenue.
-- Elle ne demande AUCUNE des migrations 088 à 099 (jamais un rejeu complet). Elle dépend de : 001 (socle), 002 (chantiers), 004 (factures, scans, décisions, lignes lues),
-- 005 (remplacer_lignes_facture, relier_facture_chantier), 009 (listes fermées), 012 (par où, cadenas), 013 (mode d'emploi), 050 (espaces), 075 (lignes_facture_detail,
-- lignes_facture_corrigees : elle remplace la version 075 de remplacer_lignes_facture) et des rôles robot_courrier (054) et robot_lecture (058).
--
-- Ce que fait ce fichier :
--   1. Une table SOURCE en ajout seul pur, affectations_achats : une ligne = une réponse posée à UNE question sur UN endroit. La réponse courante d'un endroit est sa
--      DERNIÈRE ligne (ordre) ; rien ne s'efface, changer = une ligne de plus ; « ↺ Comme au-dessus » (comme_au_dessus) remet l'endroit sur la valeur reprise.
--   2. Un cadenas (déclencheur ba_) : aucune écriture directe, aucune mise à jour, aucune suppression. Deux seules voies : la fonction affecter_facture (une personne, par
--      l'écran ou par son assistant) et le miroir du cadre « Chantier » (point 6), chacune avec sa marque de session.
--   3. bons_de_extraction / bons_de_facture : les bons de livraison d'une facture, avec EXACTEMENT les règles de l'écran (lignes-facture.js : lectureQuiColle et bonsDe ;
--      un test de parité joue les mêmes cas des deux côtés). Une ligne n'appartient qu'à un bon (le premier qui la contient).
--   4. Deux vues (security_invoker) : v_affectation_endroits (la réponse courante de chaque endroit posé, avec endroit_existe) et v_affectation_lignes (la réponse de
--      chaque ligne, une ligne par part, montants coupés au centime, la dernière part prend le reste).
--   5. La fonction affecter_facture, SEULE voie d'écriture d'une personne : contrôles, « a changé », « déjà posé », « même valeur qu'au-dessus = pas d'exception ».
--   6. Le miroir du cadre « Chantier » (factures_identite.chantier_id, écrit par l'acceptation, « Relier », « Changer de chantier », n8n, l'assistant) : la vue lit
--      chantier_id EN DIRECT tant que la facture n'a pas de réponse « Où » de niveau facture posée par le nouveau chemin ; quand elle en a une, un changement de
--      chantier_id par l'ancien chemin ajoute une ligne « cadre_chantier » (déclencheur qui ne lève jamais d'erreur et n'écrit rien pour un robot ni sans personne).
--      AF1 n'écrit JAMAIS dans factures_identite.chantier_id.
--   7. La relecture ne fait rien perdre : remplacer_lignes_facture (copie exacte de 075, plus UN contrôle) et un déclencheur jumeau sur lignes_facture_lues refusent
--      de remplacer ou d'archiver les lignes d'une facture qui a une réponse de LIGNE ou de BON en vigueur (lignes_affectees_a_la_main ; bon : D-AF-10).
--   8. La fonction repère affectation_achats() (le serveur sait que la migration est installée).
-- Refus de affecter_facture (errcode P0001, code dans « detail », le service les traduit en français) : voie_refusee, personne_obligatoire, facture_introuvable,
-- facture_refusee, facture_archivee, bon_inconnu, ligne_inconnue, chantier_introuvable, chantier_termine, chantier_suspendu, chantier_archive (mêmes codes que
-- relier_facture_chantier, aussi pour chaque part), categorie_inconnue, ligne_sans_quantite, partage_incomplet, part_en_double, reponse_interdite, a_change ; et,
-- pour une écriture hors de la fonction : affectation_hors_fonction.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Installable SEULE : son fichier, jamais un rejeu complet. Rejouable (deux passages ne changent rien).
--   (2) APRÈS UN REJEU DE 007, rejouer 100 : 007 redonne des droits à porte, robot_reflets (n8n) et indicateurs ; les « revoke » de ce fichier les reprennent. Même sans
--       cela, la base refuse l'écriture directe (cadenas) et tout chemin autre qu'une personne (fonction et cadenas).
--   (3) APRÈS UN REJEU DE 075 (ou de 005), rejouer 100 : 075 remet sa version de remplacer_lignes_facture (sans le contrôle des lignes affectées). Le déclencheur
--       jumeau de lignes_facture_lues (point 7) tient tout de même : il refuse l'archivage des lignes.
--   (4) Limites connues, voulues : (a) une réponse posée sur un bon dont le numéro n'est plus lu (relecture, lecture qui ne colle plus) reste en base, visible dans
--       v_affectation_endroits (endroit_existe = faux) et ne s'applique à aucune ligne ; (b) une ligne partagée dont la quantité a changé (correction à la main) garde
--       son partage en base, la vue la montre « partage_a_revoir » et « à choisir » ; (c) les vues de chiffres (v_td_*, budget, prix) lisent encore chantier_id :
--       elles seront rebranchées en AF2, AVANT tout écran qui écrit (AF3). Tant qu'aucun écran ni outil n'appelle affecter_facture, aucun écart n'est possible.
--   (5) Le journal automatique du socle (zz_socle_journal) recopie chaque ligne dans journal_modifications (lisible par n8n et porte) : « aucun droit pour n8n » vaut
--       pour la fonction et les vues. n8n, indicateurs, robot_lecture et robot_courrier LISENT la table (select seul) : remplacer_lignes_facture et le déclencheur
--       jumeau s'exécutent avec les droits de l'appelant (les robots de lecture remplacent des lignes).
--   (6) Aucune fonction « security definer » ; les fonctions qui lisent des tables sont volatiles (défaut).
-- Retour arrière : scripts/100-revenir.sql (aucune ligne n'est effacée, la table reste).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures_scans') is null or to_regclass('public.factures_decisions') is null
     or to_regclass('public.lignes_facture_lues') is null or to_regclass('public.lignes_facture_detail') is null or to_regclass('public.lignes_facture_corrigees') is null
     or to_regclass('public.chantiers') is null or to_regclass('public.lignes_facture_articles') is null
     or to_regprocedure('public.remplacer_lignes_facture(uuid, jsonb, text, uuid)') is null or to_regprocedure('public.lignes_lues_corrigees_garde()') is null
     or to_regprocedure('public.statut_de_facture(uuid)') is null
     or to_regprocedure('public.poser_par_ou(text)') is null or to_regprocedure('public.poser_id_fige(text)') is null
     or to_regprocedure('public.poser_listes_socle(text)') is null or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null
     or to_regprocedure('public.remplir_mode_emploi()') is null or to_regprocedure('public.poser_liste_tables_journal()') is null
     or to_regprocedure('public.est_personne_valide(text)') is null or to_regprocedure('public.par_ou_courant()') is null
     or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null
     or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '100 demande les migrations 001, 002, 004, 005, 009, 012, 013, 050, 075 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Verrou du journal pris d'abord : la liste des tables du journal est refaite plus bas.
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les listes (écrites UNE fois ; les mots affichés sont dans js/modules/achatsfactures/affectation-mots.js, un test compare)
-- Les huit catégories de « Quoi ? » (mot pour mot celles de Mon suivi chantier), dans l'ordre des menus.
create or replace function public.liste_categories_affectation() returns text[]
language sql immutable parallel safe as $$
  select array['materiaux', 'fournitures', 'outils', 'equipements', 'engins', 'locations', 'sous_traitants', 'autres']::text[]
$$;

-- ------------------------------------------------------------------ 2. La table
create table if not exists public.affectations_achats (
  id uuid primary key default gen_random_uuid(),
  ordre bigint generated always as identity,                                            -- la dernière ligne d'un endroit est sa réponse courante
  facture_id uuid not null,
  question text not null,                                                               -- ou | quoi
  niveau text not null,                                                                 -- facture | bon | ligne
  bon_numero text,                                                                      -- le numéro du bon (niveau bon seulement), tel que lu
  ligne_id uuid,                                                                        -- la ligne en cours (niveau ligne seulement) ; clé étrangère vers lignes_facture_lues
  ligne_position integer,                                                               -- trace : la position de la ligne au moment du choix
  lignes_du_bon uuid[],                                                                 -- niveau bon : les lignes en cours que le bon couvrait au moment du choix (bon FIGÉ)
  reponse text not null,
  chantier_id uuid,
  categorie text,
  parts jsonb,
  origine text not null default 'personne'
);
select public.poser_socle('affectations_achats');
select public.poser_listes_socle('affectations_achats');
select public.poser_par_ou('affectations_achats');
alter table public.affectations_achats drop constraint if exists affectations_achats_facture_fk;
alter table public.affectations_achats add constraint affectations_achats_facture_fk foreign key (espace_id, facture_id) references public.factures_identite (espace_id, id);
alter table public.affectations_achats drop constraint if exists affectations_achats_ligne_fk;
alter table public.affectations_achats add constraint affectations_achats_ligne_fk foreign key (espace_id, ligne_id) references public.lignes_facture_lues (espace_id, id);
alter table public.affectations_achats drop constraint if exists affectations_achats_chantier_fk;
alter table public.affectations_achats add constraint affectations_achats_chantier_fk foreign key (espace_id, chantier_id) references public.chantiers (espace_id, id);
comment on table public.affectations_achats is 'Où va une facture (chantier, Stock, Aucun chantier, partage) et ce que c''est (catégorie), posé par une personne sur toute la facture, un bon de livraison ou une ligne. Ajout seul : la réponse courante d''un endroit est sa dernière ligne. Écrite seulement par affecter_facture (et le miroir du cadre « Chantier »).';
comment on column public.affectations_achats.ordre is 'Le rang d''écriture (donné par la base) : la ligne au plus grand ordre d''un endroit est sa réponse courante.';
comment on column public.affectations_achats.question is 'ou (où va la dépense) ou quoi (sa catégorie).';
comment on column public.affectations_achats.niveau is 'L''endroit de la facture : facture (toute la facture), bon (un bon de livraison), ligne (une ligne).';
comment on column public.affectations_achats.bon_numero is 'Le numéro du bon de livraison (niveau bon seulement), tel que lu sur la facture : la seule clé stable d''un bon.';
comment on column public.affectations_achats.ligne_id is 'L''identifiant de la ligne en cours (niveau ligne seulement). Les lignes d''une facture qui a une réponse de ligne en vigueur ne se remplacent plus.';
comment on column public.affectations_achats.ligne_position is 'Trace : la position de la ligne au moment du choix.';
comment on column public.affectations_achats.lignes_du_bon is 'Niveau bon : les identifiants des lignes que le bon couvrait au moment du choix (le bon est FIGÉ : une relecture ne déplace aucun montant ; une ligne qui n''est plus là ne reprend plus rien).';
comment on column public.affectations_achats.reponse is 'chantier, stock, aucun, partage, categorie, comme_au_dessus (l''endroit reprend la valeur d''au-dessus) ou a_choisir (toute la facture : rien de choisi).';
comment on column public.affectations_achats.parts is 'Le partage d''une ligne en quantités : [{ou, chantier_id, quantite}] (somme = la quantité de la ligne). Le partage de toute la facture n''existe pas encore (question posée à Jérôme).';
comment on column public.affectations_achats.origine is 'personne (posé par une personne) ou cadre_chantier (copie du cadre « Chantier » de la fiche).';

select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_question_liste', 'question = any (array[''ou'', ''quoi''])');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_niveau_liste', 'niveau = any (array[''facture'', ''bon'', ''ligne''])');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_reponse_liste',
  'reponse = any (array[''chantier'', ''stock'', ''aucun'', ''partage'', ''categorie'', ''comme_au_dessus'', ''a_choisir''])');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_origine_liste', 'origine = any (array[''personne'', ''cadre_chantier''])');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_categorie_liste', 'categorie is null or categorie = any (public.liste_categories_affectation())');
-- Une contrainte par règle (la fonction refuse avant, avec son code ; la contrainte est le filet).
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_endroit_regle',
  '(niveau = ''facture'' and bon_numero is null and ligne_id is null) or (niveau = ''bon'' and bon_numero is not null and char_length(bon_numero) between 1 and 80 and ligne_id is null) '
  || 'or (niveau = ''ligne'' and ligne_id is not null and bon_numero is null)');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_bon_lignes_regle',
  '(niveau = ''bon'') = (lignes_du_bon is not null) and (lignes_du_bon is null or cardinality(lignes_du_bon) >= 1)');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_question_regle',
  '(question = ''quoi'' and reponse in (''categorie'', ''comme_au_dessus'', ''a_choisir'')) or (question = ''ou'' and reponse in (''chantier'', ''stock'', ''aucun'', ''partage'', ''comme_au_dessus'', ''a_choisir''))');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_niveau_regle',
  'not (niveau = ''facture'' and reponse = ''comme_au_dessus'') and not (niveau <> ''facture'' and reponse = ''a_choisir'') and not (niveau <> ''ligne'' and reponse = ''partage'')');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_valeur_regle',
  '(chantier_id is not null) = (reponse = ''chantier'') and (categorie is not null) = (reponse = ''categorie'') '
  || 'and (parts is not null) = (reponse = ''partage'') and (parts is null or jsonb_typeof(parts) = ''array'')');
select public.poser_contrainte_liste('affectations_achats', 'affectations_achats_origine_regle',
  'origine = ''personne'' or (question = ''ou'' and niveau = ''facture'' and reponse = ''chantier'')');
-- La réponse courante d'un endroit : l'index lit la dernière ligne sans trier toute la facture.
create index if not exists affectations_achats_endroit_idx on public.affectations_achats (espace_id, facture_id, question, niveau, ligne_id, bon_numero, ordre desc);

-- ------------------------------------------------------------------ 3. Le cadenas (déclencheur « ba_ » : lu APRÈS le « par où » posé par le socle)
create or replace function public.affectations_achats_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  -- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits (même règle que 093 ; le compte propriétaire n'en est pas un).
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_fonction boolean := coalesce(current_setting('app.affectation_fonction', true), '') = '1' and not v_robot;
  v_miroir boolean := coalesce(current_setting('app.affectation_miroir', true), '') = 'oui' and not v_robot;
begin
  if tg_op <> 'INSERT' then
    raise exception 'affectations_achats : une réponse posée ne se modifie jamais (on en ajoute une nouvelle ; l''effacement est refusé par le socle)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  if not (v_fonction or v_miroir) or not public.est_personne_valide(v_qui) then
    raise exception 'affectations_achats : une facture s''affecte par la fiche de la facture (jamais par une écriture directe)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  if v_fonction and (new.origine <> 'personne' or coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt')) then
    raise exception 'affectations_achats : une personne affecte par l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_miroir and not v_fonction and new.origine <> 'cadre_chantier' then
    raise exception 'affectations_achats : le miroir du cadre « Chantier » n''écrit que sa copie' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  return new;
end $$;
drop trigger if exists ba_affectations_achats_garde on public.affectations_achats;
create trigger ba_affectations_achats_garde before insert or update on public.affectations_achats for each row execute function public.affectations_achats_garde();

-- ------------------------------------------------------------------ 4. Les bons de livraison d'une facture (mêmes règles que l'écran : js/modules/achatsfactures/lignes-facture.js)
-- Un montant JSON en centimes, comme l'écran : vide (absent, null, '') → null ; nombre ou texte de nombre → Math.round(x × 100), calculé en virgule flottante comme
-- JavaScript (1,005 € donne 100 centimes des deux côtés) ; autre chose → -1 (illisible).
-- Note : -1 sert seulement de marque « illisible » (un vrai montant de -0,01 € donne aussi -1 : il n'est alors jamais égal, la lecture « ne colle pas » ; c'est le côté prudent).
create or replace function public.bons_centimes(p jsonb) returns numeric
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select case
    when p is null or jsonb_typeof(p) = 'null' or (jsonb_typeof(p) = 'string' and p #>> '{}' = '') then null
    when jsonb_typeof(p) = 'number' then floor((p #>> '{}')::float8 * 100 + 0.5)::numeric
    when jsonb_typeof(p) = 'string' and btrim(p #>> '{}') ~ '^[+-]?([0-9]+\.?[0-9]*|\.[0-9]+)([eE][+-]?[0-9]+)?$' then floor(btrim(p #>> '{}')::float8 * 100 + 0.5)::numeric
    else -1 end
$$;

-- p_extraction : l'analyse du scan affiché ; p_lignes : [{position, valeur_lue_montant_ht, ajoutee_a_la_main}] (les lignes en cours).
-- « La lecture colle » (lectureQuiColle) : sans les lignes ajoutées à la main, autant de lignes que extraction.lignes_lues, la i-ème à la position i, et son montant LU
-- égal au i-ème montant lu, au centime (Math.round(x × 100) : arrondi de la moitié vers le haut). « Les bons sont justes » (bonsDe) : TOUS les bons ont un numéro (texte
-- non vide), des positions entières, 1 ≤ première, dernière ≥ première − 1, dernière ≤ n (n = lignes non ajoutées) ; sinon AUCUN bon. Un bon sans ligne n'est pas rendu.
-- rang = la place du bon dans extraction.bons (une ligne appartient au PREMIER bon qui la contient).
create or replace function public.bons_de_extraction(p_extraction jsonb, p_lignes jsonb)
returns table(numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  with lues as (
    select coalesce(case when jsonb_typeof(p_lignes) = 'array' then p_lignes end, '[]'::jsonb) as l
  ), retenues as (   -- les lignes lues par l'IA (sans celles ajoutées à la main), dans l'ordre des positions
    select (x.v ->> 'position') as pos, x.v -> 'valeur_lue_montant_ht' as m, row_number() over (order by (x.v ->> 'position')::numeric nulls last, x.o) as i
      from lues, jsonb_array_elements(lues.l) with ordinality x(v, o)
     where coalesce(x.v ->> 'ajoutee_a_la_main', 'false') <> 'true'
  ), montants as (
    select y.i, y.v from jsonb_array_elements(case when jsonb_typeof(p_extraction -> 'lignes_lues') = 'array' then p_extraction -> 'lignes_lues' else null end)
           with ordinality y(v, i)
  ), colle as (
    select jsonb_typeof(p_extraction -> 'lignes_lues') = 'array'
           and (select count(*) from retenues) = (select count(*) from montants)
           and not exists (
             select 1 from retenues r join montants m on m.i = r.i
              where r.pos is null or r.pos !~ '^-?[0-9]+(\.0+)?$' or r.pos::numeric <> r.i
                 or public.bons_centimes(r.m) is distinct from public.bons_centimes(m.v)
                 or public.bons_centimes(r.m) = -1   -- illisible d'un côté : jamais égal
           ) as ok
  ), n as (select count(*)::integer as n from retenues),
  bons as (
    select b.v, b.o::integer as rang from colle, jsonb_array_elements(case when colle.ok and jsonb_typeof(p_extraction -> 'bons') = 'array' then p_extraction -> 'bons' else '[]'::jsonb end) with ordinality b(v, o)
  ), nombres as (   -- les positions, seulement quand ce sont des nombres JSON (jamais de conversion d'un texte : un « abc » ne fait pas échouer la lecture)
    select bons.rang, bons.v,
           case when jsonb_typeof(bons.v -> 'premiere_ligne') = 'number' then (bons.v ->> 'premiere_ligne')::numeric end as p,
           case when jsonb_typeof(bons.v -> 'derniere_ligne') = 'number' then (bons.v ->> 'derniere_ligne')::numeric end as d
      from bons
  ), justes as (
    select x.rang, x.v ->> 'numero' as numero, x.p, x.d,
           coalesce(jsonb_typeof(x.v) = 'object' and jsonb_typeof(x.v -> 'numero') = 'string' and (x.v ->> 'numero') <> ''
                    and x.p = trunc(x.p) and x.d = trunc(x.d) and x.p >= 1 and x.d >= x.p - 1 and x.d <= (select n.n from n), false) as juste
      from nombres x
  )
  select j.numero, j.p::integer, j.d::integer, j.rang
    from justes j
   where not exists (select 1 from justes k where not k.juste)
     and j.d >= j.p
   order by j.rang
$$;
-- Les bons de la facture : l'analyse du scan AFFICHÉ (même règle que la vue factures : le dernier scan, ou, pour une facture décidée, le dernier arrivé avant la
-- décision) et les lignes en cours (lignes_facture_detail : montant LU, lignes ajoutées à la main).
create or replace function public.bons_de_facture(p_facture_id uuid)
returns table(numero text, premiere_ligne integer, derniere_ligne integer, rang integer)
language sql
set search_path = public, pg_temp as $$
  select b.numero, b.premiere_ligne, b.derniere_ligne, b.rang
    from (select (select s0.extraction from public.factures_scans s0
                   where s0.facture_id = p_facture_id
                   order by (d.decision not in ('accepter', 'refuser') or d.decision is null or s0.copie_le <= d.decide_le) desc, s0.rang desc
                   limit 1) as extraction
            from (select 1) un
            left join lateral (select d0.decision, d0.decide_le from public.factures_decisions d0 where d0.facture_id = p_facture_id order by d0.rang desc limit 1) d on true) s
   cross join lateral public.bons_de_extraction(
     s.extraction,
     (select coalesce(jsonb_agg(jsonb_build_object('position', l."position", 'valeur_lue_montant_ht', l.valeur_lue_montant_ht, 'ajoutee_a_la_main', l.ajoutee_a_la_main)
                                order by l."position"), '[]'::jsonb)
        from public.lignes_facture_detail l where l.facture_id = p_facture_id)) b
$$;

-- ------------------------------------------------------------------ 5. Les réponses en vigueur
-- La facture a-t-elle une réponse de LIGNE ou de BON en vigueur (la dernière ligne d'un endroit « ligne » ou « bon » n'est pas « Comme au-dessus ») qui couvre une
-- ligne ENCORE EN COURS (la ligne elle-même, ou une des lignes figées du bon) ? Lu par remplacer_lignes_facture et par le déclencheur jumeau des lignes lues (droits de
-- l'appelant : les robots de lecture lisent la table). D-AF-10 (décision de Jérôme du 15/12/2026) : un bon qui a son propre chantier (ou sa propre catégorie) bloque la
-- relecture comme une ligne ; remis sur « Comme au-dessus », il ne bloque plus. Une réponse dont toutes les lignes sont déjà archivées (orpheline) ne bloque rien.
create or replace function public.facture_a_lignes_affectees(p_facture_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select exists (
    select 1 from (select distinct on (a.question, a.niveau, a.ligne_id, a.bon_numero) a.reponse, a.niveau, a.ligne_id, a.lignes_du_bon
                     from public.affectations_achats a
                    where a.facture_id = p_facture_id and a.niveau in ('ligne', 'bon')
                    order by a.question, a.niveau, a.ligne_id, a.bon_numero, a.ordre desc) x
     where x.reponse <> 'comme_au_dessus'
       and exists (select 1 from public.lignes_facture_lues l
                    where l.facture_id = p_facture_id and l.archive_le is null
                      and (case when x.niveau = 'ligne' then l.id = x.ligne_id else l.id = any (x.lignes_du_bon) end)))
$$;

-- ------------------------------------------------------------------ 6. Les vues de lecture
-- 6.1 La réponse courante de chaque endroit posé (comme_au_dessus compris : l'écran lit ici l'ordre à renvoyer, « ordre_vu »). endroit_existe : vrai pour la facture ; pour un
-- bon, son numéro est encore rendu par bons_de_facture ET toutes les lignes qu'il couvrait sont encore en cours ; pour une ligne, elle est encore en cours. Faux : la réponse
-- reste (visible ici), elle ne s'applique à aucune ligne.
create or replace view public.v_affectation_endroits with (security_invoker = true) as
select a.espace_id, a.facture_id, a.question, a.niveau, a.bon_numero, a.ligne_id, a.ligne_position, a.lignes_du_bon, a.ordre, a.reponse, a.chantier_id, a.categorie, a.parts,
       a.origine, a.cree_par, a.cree_le, a.par_ou,
       case a.niveau
         when 'facture' then true
         when 'bon' then exists (select 1 from public.bons_de_facture(a.facture_id) b where b.numero = a.bon_numero)
                         and not exists (select 1 from unnest(a.lignes_du_bon) u(id)
                                          where not exists (select 1 from public.lignes_facture_lues l where l.id = u.id and l.facture_id = a.facture_id and l.archive_le is null))
         else exists (select 1 from public.lignes_facture_lues l where l.id = a.ligne_id and l.facture_id = a.facture_id and l.archive_le is null)
       end as endroit_existe
  from (select distinct on (x.facture_id, x.question, x.niveau, x.bon_numero, x.ligne_id) x.*
          from public.affectations_achats x
         order by x.facture_id, x.question, x.niveau, x.bon_numero, x.ligne_id, x.ordre desc) a;
comment on view public.v_affectation_endroits is 'La réponse courante de chaque endroit posé d''une facture (toute la facture, un bon, une ligne), avec son ordre (à renvoyer en « ordre_vu ») et endroit_existe (faux : le bon ou la ligne n''est plus sur la facture ; la réponse reste, elle ne s''applique à rien).';

-- 6.2 La réponse de chaque morceau de la facture, UNE RANGÉE PAR PART. Trois sortes de rangées (rangee) :
--   « ligne » : chaque ligne de facture en cours (sans les lignes vides) ;
--   « toute_la_facture » : une facture SANS ligne (non vide) a une rangée pour son montant HT d'en-tête (vide s'il n'est pas lu) ;
--   « reste » : une facture AVEC lignes dont le montant HT d'en-tête diffère de la somme des lignes a une rangée « reste non réparti » (en-tête − somme des lignes).
--   Ces deux dernières portent la réponse de toute la facture. Le reste = en-tête − somme des lignes ARRONDIES au centime (la somme exacte des parts des lignes).
--   SIGNE : les montants sont rangés au signe de l'en-tête (positif, 004), type_document dit « avoir » et le signe s'applique comme dans les vues de chiffres (036 : un
--   avoir compte en moins). Un AVOIR dont les lignes sont lues en négatif (somme des lignes < 0) : lignes et parts sont ramenées au signe de l'en-tête (× −1).
-- bon_numero d'une ligne : le bon FIGÉ dont une réponse courante couvre la ligne (« Où », sinon « Quoi ») ; vide si aucune réponse de bon ne la couvre (l'écran, AF3,
-- groupe les lignes par bon de son côté).
-- « Où » d'une ligne : sa réponse (hors « Comme au-dessus »), sinon celle de son bon (bon FIGÉ : la ligne est dans les lignes_du_bon de la réponse courante du bon), sinon celle
-- de toute la facture posée par une personne ; sinon (rien de posé, ou la dernière réponse de la facture est la copie du cadre « Chantier ») le chantier du cadre lu EN
-- DIRECT (factures_identite.chantier_id ; vide = « à choisir »). Une ligne partagée (quantités) donne une rangée par part ; si sa quantité ne fait plus la somme du
-- partage : partage_a_revoir, « à choisir » (le partage reste en base).
-- ARRONDI (règle unique) : chaque part est arrondie au centime, la DERNIÈRE part (ordre du tableau « parts ») reçoit le reste : la somme des parts égale exactement le
-- montant de la ligne. Montant vide : part vide (jamais 0).
-- « Quoi » : même héritage (ligne, bon, facture), sans partage. categorie_utile = faux seulement si TOUTES les parts de la ligne vont sur « Aucun chantier ».
create or replace view public.v_affectation_lignes with (security_invoker = true) as
select i.espace_id, i.id as facture_id, z.rangee, z.ligne_id, z."position", z.bon_numero, z.montant_ht, z.quantite, f.type_document,
       z.ou, z.chantier_id, z.part_quantite, z.part_montant_ht, z.ou_vient_de, z.ou_ordre, z.partage_a_revoir,
       z.categorie, z.categorie_vient_de, z.categorie_utile
  from public.factures_identite i
  left join lateral (   -- UNE fois par facture : ses réponses de niveau facture, les réponses courantes de ses bons (hors « Comme au-dessus »), son en-tête
    select (select to_jsonb(a) from public.affectations_achats a where a.facture_id = i.id and a.question = 'ou' and a.niveau = 'facture' and a.ligne_id is null and a.bon_numero is null
             order by a.ordre desc limit 1) as fo,
           (select to_jsonb(a) from public.affectations_achats a where a.facture_id = i.id and a.question = 'quoi' and a.niveau = 'facture' and a.ligne_id is null and a.bon_numero is null
             order by a.ordre desc limit 1) as fq,
           (select coalesce(jsonb_agg(jsonb_build_object('question', b.question, 'bon_numero', b.bon_numero, 'reponse', b.reponse, 'chantier_id', b.chantier_id,
                                                         'categorie', b.categorie, 'ordre', b.ordre, 'lignes', to_jsonb(b.lignes_du_bon))), '[]'::jsonb)
              from (select distinct on (a.question, a.bon_numero) a.question, a.bon_numero, a.reponse, a.chantier_id, a.categorie, a.ordre, a.lignes_du_bon
                      from public.affectations_achats a where a.facture_id = i.id and a.niveau = 'bon'
                     order by a.question, a.bon_numero, a.ordre desc) b
             where b.reponse <> 'comme_au_dessus') as bons,
           e.montant_ht as entete_ht, coalesce(e.type_document, 'facture') as type_document
      from (select 1) u left join lateral (select f0.montant_ht, f0.type_document from public.factures f0 where f0.id = i.id) e on true
  ) f on true
  cross join lateral (   -- La réponse de TOUTE la facture (reprise par les lignes qui n'ont rien de plus proche)
    select k.vient,
           case k.vient when 'facture' then f.fo ->> 'reponse' when 'cadre_chantier' then 'chantier' else 'a_choisir' end as reponse,
           case k.vient when 'facture' then (f.fo ->> 'chantier_id')::uuid when 'cadre_chantier' then i.chantier_id end as chantier_id,
           case when k.vient in ('facture', 'cadre_chantier') then (f.fo ->> 'ordre')::bigint end as ordre,
           case when f.fq ->> 'reponse' = 'categorie' then f.fq ->> 'categorie' end as categorie,
           case when f.fq ->> 'reponse' = 'categorie' then 'facture' else 'rien' end as categorie_vient_de
      from (select case when f.fo is not null and f.fo ->> 'origine' = 'personne' then 'facture'
                        when i.chantier_id is not null then 'cadre_chantier' else 'rien' end as vient) k
  ) h
  cross join lateral (   -- Les lignes en cours non vides : combien, le signe (avoir lu en négatif : × −1), et la somme des montants ARRONDIS au centime, au signe de l'en-tête
    select y.n, y.sgn, y.sgn * y.somme_arr as somme
      from (select count(*)::integer as n, sum(round(l.montant_ht, 2)) as somme_arr,
                   case when f.type_document = 'avoir' and sum(l.montant_ht) < 0 then -1 else 1 end::numeric as sgn
              from public.lignes_facture_detail l where l.facture_id = i.id and not l.ligne_vide) y
  ) lg
  cross join lateral (
    select 'ligne'::text as rangee, l.id as ligne_id, l."position", coalesce(bo.v ->> 'bon_numero', bq.v ->> 'bon_numero') as bon_numero, lg.sgn * l.montant_ht as montant_ht, l.quantite,
           p.ou, p.chantier_id, p.part_quantite, p.part_montant_ht, r.ou_vient_de, r.ou_ordre, r.a_revoir as partage_a_revoir,
           q.categorie, q.categorie_vient_de, p.utile as categorie_utile
      from public.lignes_facture_detail l
      left join lateral (select a.reponse, a.chantier_id, a.parts, a.ordre from public.affectations_achats a
                          where a.facture_id = i.id and a.question = 'ou' and a.niveau = 'ligne' and a.ligne_id = l.id and a.bon_numero is null order by a.ordre desc limit 1) lo on true
      left join lateral (select a.reponse, a.categorie from public.affectations_achats a
                          where a.facture_id = i.id and a.question = 'quoi' and a.niveau = 'ligne' and a.ligne_id = l.id and a.bon_numero is null order by a.ordre desc limit 1) lq on true
      left join lateral (select e.v from jsonb_array_elements(f.bons) e(v) where e.v ->> 'question' = 'ou' and e.v -> 'lignes' ? l.id::text
                          order by (e.v ->> 'ordre')::bigint desc limit 1) bo on true
      left join lateral (select e.v from jsonb_array_elements(f.bons) e(v) where e.v ->> 'question' = 'quoi' and e.v -> 'lignes' ? l.id::text
                          order by (e.v ->> 'ordre')::bigint desc limit 1) bq on true
      cross join lateral (   -- « Où » : d'où vient la réponse, et laquelle
        select s.ou_vient_de, s.reponse, s.chantier_id, s.parts, s.ou_ordre,
               (s.ou_vient_de = 'ligne' and s.reponse = 'partage'
                and (l.quantite is null or l.quantite <= 0
                     or abs(coalesce((select sum((e.v ->> 'quantite')::numeric) from jsonb_array_elements(s.parts) e(v)), 0) - l.quantite) > 0.001)) as a_revoir
          from (select case when lo.reponse is not null and lo.reponse <> 'comme_au_dessus' then 'ligne' when bo.v is not null then 'bon' else h.vient end as ou_vient_de) k
          cross join lateral (
            select k.ou_vient_de,
                   case k.ou_vient_de when 'ligne' then lo.reponse when 'bon' then bo.v ->> 'reponse' else h.reponse end as reponse,
                   case k.ou_vient_de when 'ligne' then lo.chantier_id when 'bon' then (bo.v ->> 'chantier_id')::uuid else h.chantier_id end as chantier_id,
                   case k.ou_vient_de when 'ligne' then lo.parts end as parts,
                   case k.ou_vient_de when 'ligne' then lo.ordre when 'bon' then (bo.v ->> 'ordre')::bigint else h.ordre end as ou_ordre) s
      ) r
      cross join lateral (   -- Les parts : une seule (toute la ligne), ou le partage de la ligne en quantités
        select x.ou, x.chantier_id, x.part_quantite,
               case when l.montant_ht is null then null
                    when x.dernier then round(lg.sgn * l.montant_ht, 2) - coalesce(sum(round(lg.sgn * l.montant_ht * x.fraction, 2)) over (order by x.ord rows between unbounded preceding and 1 preceding), 0)
                    else round(lg.sgn * l.montant_ht * x.fraction, 2) end as part_montant_ht,
               bool_or(x.ou <> 'aucun') over () as utile
          from (
            select e.ord, e.v ->> 'ou' as ou, nullif(e.v ->> 'chantier_id', '')::uuid as chantier_id, (e.v ->> 'quantite')::numeric as part_quantite,
                   (e.v ->> 'quantite')::numeric / l.quantite as fraction, e.ord = count(*) over () as dernier
              from jsonb_array_elements(case when r.reponse = 'partage' and not r.a_revoir and jsonb_typeof(r.parts) = 'array' then r.parts else '[]'::jsonb end) with ordinality e(v, ord)
            union all
            select 1, case when r.a_revoir then 'a_choisir' else r.reponse end, case when r.a_revoir then null else r.chantier_id end, l.quantite, 1::numeric, true
             where r.reponse <> 'partage' or r.a_revoir
          ) x
      ) p
      cross join lateral (   -- « Quoi »
        select case when lq.reponse is not null and lq.reponse <> 'comme_au_dessus' then lq.categorie when bq.v is not null then bq.v ->> 'categorie' else h.categorie end as categorie,
               case when lq.reponse is not null and lq.reponse <> 'comme_au_dessus' then 'ligne' when bq.v is not null then 'bon' else h.categorie_vient_de end as categorie_vient_de
      ) q
     where l.facture_id = i.id and not l.ligne_vide
    union all
    -- Une facture sans ligne : son montant d'en-tête, porté par la réponse de toute la facture ; une facture dont les lignes ne font pas l'en-tête : le reste non réparti.
    select case when lg.n = 0 then 'toute_la_facture' else 'reste' end, null::uuid, null::integer, null::text,
           round(case when lg.n = 0 then f.entete_ht else f.entete_ht - coalesce(lg.somme, 0) end, 2), null::numeric,
           h.reponse, h.chantier_id, null::numeric, round(case when lg.n = 0 then f.entete_ht else f.entete_ht - coalesce(lg.somme, 0) end, 2),
           h.vient, h.ordre, false, h.categorie, h.categorie_vient_de, h.reponse <> 'aucun'
     where lg.n = 0 or (f.entete_ht is not null and f.entete_ht - coalesce(lg.somme, 0) <> 0)
  ) z;
comment on view public.v_affectation_lignes is 'La réponse de chaque morceau d''une facture, une rangée par part : chaque ligne en cours (rangee = ligne), le montant d''une facture sans ligne (toute_la_facture), l''écart entre l''en-tête et la somme des lignes (reste). Où (chantier, stock, aucun, a_choisir), d''où vient la réponse (ligne, bon, facture, cadre_chantier, rien), la part du montant (au centime, la dernière part prend le reste), la catégorie reprise et si elle compte.';

-- ------------------------------------------------------------------ 7. La valeur reprise d'au-dessus (pour « même valeur qu'au-dessus = pas d'exception » ; même règle que la vue)
-- Rend {reponse, chantier_id, categorie} de l'endroit au-dessus de (niveau, ligne) ; null pour toute la facture (rien au-dessus).
create or replace function public.affectation_au_dessus(p_facture_id uuid, p_question text, p_niveau text, p_ligne_id uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_a record; v_ch uuid;
begin
  if p_niveau = 'facture' then return null; end if;
  if p_niveau = 'ligne' then
    -- Le bon FIGÉ qui couvre la ligne : la réponse courante d'un bon (hors « Comme au-dessus ») dont les lignes_du_bon contiennent la ligne ; la plus récente si plusieurs.
    select b.reponse, b.chantier_id, b.categorie into v_a
      from (select distinct on (a.bon_numero) a.reponse, a.chantier_id, a.categorie, a.ordre, a.lignes_du_bon from public.affectations_achats a
             where a.facture_id = p_facture_id and a.question = p_question and a.niveau = 'bon' order by a.bon_numero, a.ordre desc) b
     where b.reponse <> 'comme_au_dessus' and p_ligne_id = any (b.lignes_du_bon)
     order by b.ordre desc limit 1;
    if found then return jsonb_build_object('reponse', v_a.reponse, 'chantier_id', v_a.chantier_id, 'categorie', v_a.categorie); end if;
  end if;
  -- Toute la facture (la copie du cadre « Chantier » se lit en direct).
  select a.reponse, a.chantier_id, a.categorie, a.origine into v_a from public.affectations_achats a
   where a.facture_id = p_facture_id and a.question = p_question and a.niveau = 'facture' order by a.ordre desc limit 1;
  if found and v_a.origine = 'personne' then
    return jsonb_build_object('reponse', v_a.reponse, 'chantier_id', v_a.chantier_id, 'categorie', v_a.categorie);
  end if;
  if p_question = 'ou' then
    select i.chantier_id into v_ch from public.factures_identite i where i.id = p_facture_id;
    if v_ch is not null then return jsonb_build_object('reponse', 'chantier', 'chantier_id', v_ch, 'categorie', null); end if;
  end if;
  return jsonb_build_object('reponse', 'a_choisir', 'chantier_id', null, 'categorie', null);
end $$;

-- ------------------------------------------------------------------ 8. La porte d'écriture : affecter_facture (droits de l'appelant, jamais « security definer » ; rôle porte seulement)
-- Rend {resultat: ecrit | deja_pose | comme_au_dessus, ordre (la ligne écrite, ou la courante), reponse (écrite, ou courante)}.
-- p_ordre_vu : l'ordre de la dernière réponse de CET endroit lue par l'appelant (vide = rien n'était posé). p_chantier_id_vu (niveau facture, question « Où ») : le chantier
-- du cadre lu par l'appelant (vide permis). Différent de la base : refus a_change, rien n'est écrit.
-- Un bon : la base range avec la réponse les lignes en cours qu'il couvre (bon FIGÉ). Un numéro de bon présent deux fois sur la facture = UN bon : il couvre les lignes de
-- ses deux plages (une ligne n'appartient qu'au premier bon de la lecture qui la contient).
create or replace function public.affecter_facture(p_facture_id uuid, p_question text, p_niveau text, p_bon_numero text, p_ligne_id uuid, p_ligne_position integer,
  p_reponse text, p_chantier_id uuid, p_categorie text, p_parts jsonb, p_ordre_vu bigint, p_chantier_id_vu uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := btrim(coalesce(p_qui, ''));
  v_par_ou text := public.par_ou_courant();
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_bon text := nullif(btrim(coalesce(p_bon_numero, '')), '');
  v_i record; v_statut text; v_cur record; v_quantite numeric; v_parts jsonb := null; v_part jsonb; v_somme numeric := 0; v_cles text[] := '{}'; v_cle text;
  v_ch uuid; v_ch_statut public.statut_chantier; v_ch_archive boolean; v_dessus jsonb; v_propre boolean; v_ecrit text; v_ordre bigint; v_id uuid;
  v_chantiers uuid[] := '{}'; v_lignes uuid[] := null;
begin
  -- Qui et par où : une personne, par l'écran ou son assistant ; jamais n8n ni un robot.
  if v_robot or coalesce(v_par_ou, '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt') then
    raise exception 'Une facture s''affecte par l''écran ou par l''assistant d''une personne' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if not public.est_personne_valide(v_qui) or v_qui is distinct from public.utilisateur_courant() then
    raise exception 'Une facture est affectée par une personne (son adresse e-mail est obligatoire)' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  perform public.espace_obligatoire();
  perform 1 from public.factures_identite where id = p_facture_id for update;
  select i.id, i.chantier_id, i.archive_le into v_i from public.factures_identite i where i.id = p_facture_id;
  if not found then
    raise exception 'Facture introuvable' using errcode = 'P0001', detail = 'facture_introuvable';
  end if;
  v_statut := public.statut_de_facture(p_facture_id)::text;
  if v_statut = 'refusee' then
    raise exception 'Cette facture est refusée : on ne l''affecte pas' using errcode = 'P0001', detail = 'facture_refusee';
  end if;
  if v_i.archive_le is not null then
    raise exception 'La facture est archivée, sors-la d''abord des archives' using errcode = 'P0001', detail = 'facture_archivee';
  end if;

  -- La forme de la demande (listes fermées et règles de la table). Le partage se pose sur une LIGNE seulement (celui de toute la facture n'existe pas encore).
  if p_question is null or p_question not in ('ou', 'quoi') or p_niveau is null or p_niveau not in ('facture', 'bon', 'ligne') or p_reponse is null
     or (p_question = 'quoi' and p_reponse not in ('categorie', 'comme_au_dessus', 'a_choisir'))
     or (p_question = 'ou' and p_reponse not in ('chantier', 'stock', 'aucun', 'partage', 'comme_au_dessus', 'a_choisir'))
     or (p_niveau = 'facture' and p_reponse = 'comme_au_dessus') or (p_niveau <> 'facture' and p_reponse = 'a_choisir') or (p_niveau <> 'ligne' and p_reponse = 'partage')
     or (p_niveau = 'facture' and (v_bon is not null or p_ligne_id is not null)) or (p_niveau = 'bon' and (v_bon is null or p_ligne_id is not null))
     or (p_niveau = 'ligne' and (p_ligne_id is null or v_bon is not null)) or char_length(coalesce(v_bon, '')) > 80
     or (p_reponse <> 'chantier' and p_chantier_id is not null) or (p_reponse = 'chantier' and p_chantier_id is null)
     or (p_reponse <> 'categorie' and p_categorie is not null) or (p_reponse = 'categorie' and p_categorie is null)
     or (p_reponse <> 'partage' and p_parts is not null) or (p_reponse = 'partage' and p_parts is null) then
    raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
  end if;

  -- La réponse courante de cet endroit (lue AVANT de vérifier qu'il existe : une réponse orpheline se remet sur « Comme au-dessus »).
  select a.ordre, a.reponse, a.chantier_id, a.categorie, a.parts, a.lignes_du_bon into v_cur from public.affectations_achats a
   where a.facture_id = p_facture_id and a.question = p_question and a.niveau = p_niveau
     and a.bon_numero is not distinct from v_bon and a.ligne_id is not distinct from (case when p_niveau = 'ligne' then p_ligne_id end)
   order by a.ordre desc limit 1;

  -- L'endroit existe encore. Un bon : les lignes en cours qu'il couvre maintenant (rangées avec la réponse). Exception : « Comme au-dessus » sur un endroit qui a une
  -- réponse courante passe même s'il n'existe plus (réponse orpheline, visible dans v_affectation_endroits) ; un bon garde alors les lignes de sa réponse courante.
  if p_niveau = 'bon' and p_reponse = 'comme_au_dessus' and v_cur.ordre is not null then
    v_lignes := v_cur.lignes_du_bon;
  elsif p_niveau = 'bon' then
    select array_agg(l.id order by l."position") into v_lignes
      from public.lignes_facture_detail l
     where l.facture_id = p_facture_id and not l.ajoutee_a_la_main
       and (select b.numero from public.bons_de_facture(p_facture_id) b where l."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = v_bon;
    if v_lignes is null then
      raise exception 'Ce bon de livraison n''est pas sur cette facture' using errcode = 'P0001', detail = 'bon_inconnu';
    end if;
  end if;
  if p_niveau = 'ligne' then
    select l.quantite into v_quantite from public.lignes_facture_detail l where l.id = p_ligne_id and l.facture_id = p_facture_id;
    if not found and not (p_reponse = 'comme_au_dessus' and v_cur.ordre is not null) then
      raise exception 'Cette ligne n''existe plus : recharge la page' using errcode = 'P0001', detail = 'ligne_inconnue';
    end if;
  end if;

  -- « A changé » : la dernière réponse de cet endroit n'est plus celle que l'appelant a lue ; ou le cadre « Chantier » a changé (toute la facture, « Où »).
  if v_cur.ordre is distinct from p_ordre_vu or (p_niveau = 'facture' and p_question = 'ou' and v_i.chantier_id is distinct from p_chantier_id_vu) then
    raise exception 'Cette facture vient de changer : recharge la page' using errcode = 'P0001', detail = 'a_change';
  end if;

  -- La catégorie.
  if p_reponse = 'categorie' and not (p_categorie = any (public.liste_categories_affectation())) then
    raise exception 'Cette catégorie n''existe pas' using errcode = 'P0001', detail = 'categorie_inconnue';
  end if;

  -- Le partage d'une ligne : forme, parts, somme ; normalisé ({ou, chantier_id, quantite}, nombres en numeric : 3 = 3.0).
  if p_reponse = 'partage' then
    if v_quantite is null or v_quantite <= 0 then
      raise exception 'Cette ligne n''a pas de quantité : elle ne peut pas se partager' using errcode = 'P0001', detail = 'ligne_sans_quantite';
    end if;
    if jsonb_typeof(p_parts) <> 'array' or jsonb_array_length(p_parts) > 20 then
      raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
    end if;
    if jsonb_array_length(p_parts) < 2 then
      raise exception 'Le partage doit compter au moins 2 parts' using errcode = 'P0001', detail = 'partage_incomplet';
    end if;
    v_parts := '[]'::jsonb;
    for v_part in select e.v from jsonb_array_elements(p_parts) e(v) loop
      if jsonb_typeof(v_part) <> 'object' or coalesce(v_part ->> 'ou', '') not in ('chantier', 'stock', 'aucun')
         or ((v_part ->> 'ou') = 'chantier') <> (nullif(v_part ->> 'chantier_id', '') is not null)
         or (nullif(v_part ->> 'chantier_id', '') is not null and (v_part ->> 'chantier_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
         or exists (select 1 from jsonb_object_keys(v_part) k where k not in ('ou', 'chantier_id', 'quantite')) then
        raise exception 'Cette réponse n''est pas permise à cet endroit' using errcode = 'P0001', detail = 'reponse_interdite';
      end if;
      if jsonb_typeof(v_part -> 'quantite') is distinct from 'number' or (v_part ->> 'quantite')::numeric <= 0 then
        raise exception 'Chaque part doit être plus grande que 0' using errcode = 'P0001', detail = 'partage_incomplet';
      end if;
      -- Une même destination (le même chantier, ou Stock, ou Aucun chantier) n'a qu'une part.
      v_cle := (v_part ->> 'ou') || ':' || coalesce(lower(v_part ->> 'chantier_id'), '');
      if v_cle = any (v_cles) then
        raise exception 'Le même chantier ne peut pas avoir deux parts' using errcode = 'P0001', detail = 'part_en_double';
      end if;
      v_cles := v_cles || v_cle;
      v_somme := v_somme + (v_part ->> 'quantite')::numeric;
      if (v_part ->> 'ou') = 'chantier' then v_chantiers := v_chantiers || (v_part ->> 'chantier_id')::uuid; end if;
      v_parts := v_parts || jsonb_build_array(jsonb_build_object('ou', v_part ->> 'ou', 'chantier_id', nullif(v_part ->> 'chantier_id', '')::uuid,
                                                                 'quantite', (v_part ->> 'quantite')::numeric));
    end loop;
    if abs(v_somme - v_quantite) > 0.001 then
      raise exception 'Le partage doit faire le total exact' using errcode = 'P0001', detail = 'partage_incomplet';
    end if;
  end if;
  if p_reponse = 'chantier' then v_chantiers := array[p_chantier_id]; end if;

  -- Les chantiers (même règle et mêmes codes que relier_facture_chantier, 005), pour la réponse et pour chaque part.
  foreach v_ch in array v_chantiers loop
    select c.statut, c.archive into v_ch_statut, v_ch_archive from public.chantiers c where c.id = v_ch for share;
    if not found then
      raise exception 'Ce chantier n''existe pas' using errcode = 'P0001', detail = 'chantier_introuvable';
    end if;
    if v_ch_statut = 'termine' then
      raise exception 'Le chantier est terminé' using errcode = 'P0001', detail = 'chantier_termine';
    elsif v_ch_statut = 'suspendu' then
      raise exception 'Le chantier est suspendu' using errcode = 'P0001', detail = 'chantier_suspendu';
    end if;
    if v_ch_archive then
      raise exception 'Le chantier est archivé' using errcode = 'P0001', detail = 'chantier_archive';
    end if;
  end loop;

  -- Déjà posé : la même réponse que la courante (parts comparées normalisées ; pour un bon, les mêmes lignes couvertes), ou « Comme au-dessus » sur un endroit qui suit
  -- déjà le dessus. Rien n'est écrit.
  v_propre := v_cur.ordre is not null and v_cur.reponse <> 'comme_au_dessus';
  if (v_cur.ordre is not null and v_cur.reponse = p_reponse and v_cur.chantier_id is not distinct from p_chantier_id and v_cur.categorie is not distinct from p_categorie
      and v_cur.parts is not distinct from v_parts and v_cur.lignes_du_bon is not distinct from v_lignes)
     or (p_reponse = 'comme_au_dessus' and not v_propre and (v_cur.ordre is null or v_cur.lignes_du_bon is not distinct from v_lignes)) then
    return jsonb_build_object('resultat', 'deja_pose', 'ordre', v_cur.ordre, 'reponse', coalesce(v_cur.reponse, p_reponse));
  end if;
  -- « Même valeur qu'au-dessus = pas d'exception » (bon et ligne) : sans réponse propre, rien n'est écrit ; avec une réponse propre, on écrit « Comme au-dessus ».
  v_ecrit := p_reponse;
  if p_niveau <> 'facture' and p_reponse not in ('comme_au_dessus', 'partage') then
    v_dessus := public.affectation_au_dessus(p_facture_id, p_question, p_niveau, p_ligne_id);
    if v_dessus ->> 'reponse' = p_reponse and (v_dessus ->> 'chantier_id')::uuid is not distinct from p_chantier_id and (v_dessus ->> 'categorie') is not distinct from p_categorie then
      if not v_propre then
        return jsonb_build_object('resultat', 'comme_au_dessus', 'ordre', v_cur.ordre, 'reponse', coalesce(v_cur.reponse, 'comme_au_dessus'));
      end if;
      v_ecrit := 'comme_au_dessus';
    end if;
  end if;

  begin
    perform set_config('app.affectation_fonction', '1', true);
    insert into public.affectations_achats (facture_id, question, niveau, bon_numero, ligne_id, ligne_position, lignes_du_bon, reponse, chantier_id, categorie, parts, origine)
    values (p_facture_id, p_question, p_niveau, v_bon, case when p_niveau = 'ligne' then p_ligne_id end, case when p_niveau = 'ligne' then p_ligne_position end, v_lignes,
            v_ecrit, case when v_ecrit = 'chantier' then p_chantier_id end, case when v_ecrit = 'categorie' then p_categorie end,
            case when v_ecrit = 'partage' then v_parts end, 'personne')
    returning id, ordre into v_id, v_ordre;
    perform set_config('app.affectation_fonction', '', true);
  exception when others then
    perform set_config('app.affectation_fonction', '', true);
    raise;
  end;
  -- Journal lisible, UNE ligne par geste, rangée sur la FACTURE (table « factures », la fiche : c'est elle qu'on relit) ; action « modification » (la liste fermée des
  -- actions de 009 n'a pas de mot « affectation »). Le socle note en plus la ligne ajoutée dans affectations_achats (zz_socle_journal).
  perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, p_qui_id,
    jsonb_build_object('question', p_question, 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end,
                       'reponse', v_cur.reponse, 'chantier_id', v_cur.chantier_id, 'categorie', v_cur.categorie, 'parts', v_cur.parts),
    jsonb_build_object('question', p_question, 'niveau', p_niveau, 'bon_numero', v_bon, 'ligne_id', case when p_niveau = 'ligne' then p_ligne_id end,
                       'reponse', v_ecrit, 'chantier_id', case when v_ecrit = 'chantier' then p_chantier_id end, 'categorie', case when v_ecrit = 'categorie' then p_categorie end,
                       'parts', case when v_ecrit = 'partage' then v_parts end, 'id', v_id));
  return jsonb_build_object('resultat', 'ecrit', 'ordre', v_ordre, 'reponse', v_ecrit);
end $$;

-- ------------------------------------------------------------------ 9. Le miroir du cadre « Chantier » (factures_identite.chantier_id)
-- Il n'écrit une ligne « cadre_chantier » QUE si la facture a déjà une réponse « Où » de niveau facture posée par le nouveau chemin (une personne), et seulement quand le
-- nouveau chantier_id n'est pas vide et diffère de l'ancien (clause WHEN). Il saute les robots et les écritures sans personne. Il ne lève JAMAIS d'erreur : un souci
-- inattendu est noté (avertissement) et l'écriture de l'ancien chemin passe (« Relier » et « Changer de chantier » ne doivent jamais casser).
create or replace function public.affectation_miroir_chantier() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_cur record;
begin
  if v_robot or not public.est_personne_valide(v_qui) then return null; end if;
  begin
    if not exists (select 1 from public.affectations_achats a where a.facture_id = new.id and a.question = 'ou' and a.niveau = 'facture' and a.origine = 'personne') then
      return null;
    end if;
    select a.reponse, a.chantier_id, a.origine into v_cur from public.affectations_achats a
     where a.facture_id = new.id and a.question = 'ou' and a.niveau = 'facture' order by a.ordre desc limit 1;
    if v_cur.origine = 'cadre_chantier' and v_cur.chantier_id = new.chantier_id then return null; end if;
    perform set_config('app.affectation_miroir', 'oui', true);
    insert into public.affectations_achats (facture_id, question, niveau, reponse, chantier_id, origine)
    values (new.id, 'ou', 'facture', 'chantier', new.chantier_id, 'cadre_chantier');
    perform set_config('app.affectation_miroir', '', true);
  exception when others then
    perform set_config('app.affectation_miroir', '', true);
    raise warning 'Affectation : la copie du cadre « Chantier » n''a pas pu être écrite (%)', sqlstate;
  end;
  return null;
end $$;
drop trigger if exists zy_affectation_miroir_chantier on public.factures_identite;
create trigger zy_affectation_miroir_chantier after update of chantier_id on public.factures_identite for each row
  when (new.chantier_id is not null and new.chantier_id is distinct from old.chantier_id) execute function public.affectation_miroir_chantier();

-- ------------------------------------------------------------------ 10. La relecture ne fait rien perdre
-- 10.1 Jumeau du cadenas de 075 sur les lignes lues : archiver une ligne en cours d'une facture qui a une réponse de LIGNE en vigueur est refusé, quel que soit le rôle
-- (robot_reflets et robot_lecture ont le droit d'archiver des lignes).
create or replace function public.lignes_lues_affectees_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.archive_le is not null and old.archive_le is null and public.facture_a_lignes_affectees(old.facture_id) then
    raise exception 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_affectees_a_la_main';
  end if;
  return new;
end $$;
drop trigger if exists ac_lignes_affectees_garde on public.lignes_facture_lues;
create trigger ac_lignes_affectees_garde before update on public.lignes_facture_lues for each row execute function public.lignes_lues_affectees_garde();

-- 10.2 remplacer_lignes_facture : corps de 075, mot pour mot ; seul le refus « lignes affectées une par une » est ajouté, juste après celui des lignes corrigées (mêmes paramètres,
-- droits gardés : create or replace ne touche pas aux droits).
create or replace function public.remplacer_lignes_facture(p_facture_id uuid, p_lignes jsonb, p_qui text, p_qui_id uuid default null)
returns integer language plpgsql
set search_path = public, pg_temp as $$
declare v_avant jsonb; v_n integer; v_scan uuid;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Lignes : l''identité de la personne (qui) est obligatoire';
  end if;
  if p_lignes is null or jsonb_typeof(p_lignes) <> 'array' then
    raise exception 'Lignes : un tableau JSON est attendu';
  end if;
  perform 1 from public.factures_identite where id = p_facture_id for update;
  if not found then raise exception 'Facture introuvable : %', p_facture_id; end if;
  if public.statut_de_facture(p_facture_id) <> 'a_valider' then
    raise exception 'Facture déjà décidée : ses lignes ne peuvent plus changer';
  end if;
  -- 075 : une correction de ligne en vigueur (ou une ligne ajoutée à la main) : les lignes ne se remplacent plus.
  if exists (select 1 from public.lignes_facture_corrigees c
              where c.facture_id = p_facture_id and (c.ajoutee_a_la_main or cardinality(c.champs_corriges) > 0)) then
    raise exception 'Les lignes de cette facture ont été corrigées à la main : elles ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_corrigees_a_la_main';
  end if;
  -- 100 : une réponse de LIGNE en vigueur (chantier, Stock, partage ou catégorie posés sur une ligne) : les lignes ne se remplacent plus.
  if public.facture_a_lignes_affectees(p_facture_id) then
    raise exception 'Une ligne ou un bon de cette facture a son propre chantier (ou sa propre catégorie) : ses lignes ne se remplacent plus' using errcode = 'P0001', detail = 'lignes_affectees_a_la_main';
  end if;
  select coalesce(jsonb_agg(to_jsonb(l) order by l.position), '[]'::jsonb) into v_avant from public.lignes_facture_detail l where l.facture_id = p_facture_id;   -- 075 : le détail, pour que le journal garde aussi les lignes vides
  -- Les anciennes lignes et leurs liens sont ARCHIVÉS (jamais effacés).
  update public.lignes_facture_articles a set archive_le = now()
   where a.archive_le is null and a.ligne_id in (select l.id from public.lignes_facture_lues l where l.facture_id = p_facture_id and l.archive_le is null);
  update public.lignes_facture_lues set archive_le = now() where facture_id = p_facture_id and archive_le is null;
  select s.id into v_scan from public.factures_scans s where s.facture_id = p_facture_id order by s.rang desc limit 1;
  insert into public.lignes_facture_lues
    (facture_id, scan_id, position, reference_fournisseur, designation, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, taux_tva)
  select p_facture_id, v_scan, e.ord::integer,
         nullif(btrim(e.val ->> 'reference_fournisseur'), ''),
         e.val ->> 'designation',
         nullif(e.val ->> 'quantite', '')::numeric,
         nullif(btrim(e.val ->> 'unite'), ''),
         nullif(e.val ->> 'prix_unitaire_ht', '')::numeric,
         nullif(e.val ->> 'remise_pct', '')::numeric,
         nullif(e.val ->> 'montant_ht', '')::numeric,
         nullif(e.val ->> 'taux_tva', '')::numeric
  from jsonb_array_elements(p_lignes) with ordinality as e(val, ord);
  get diagnostics v_n = row_count;
  perform public.journaliser_modification('lignes_facture', p_facture_id, 'remplacement des lignes', p_qui, p_qui_id, v_avant, p_lignes);
  return v_n;
end $$;

-- ------------------------------------------------------------------ 11. Le repère lu par le serveur : « cette base sait affecter une facture »
create or replace function public.affectation_achats() returns boolean language sql immutable parallel safe as $$ select true $$;

-- ------------------------------------------------------------------ 12. Les droits, rôle par rôle (007 redonne tout à n8n et aux indicateurs : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.affectations_achats from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert on public.affectations_achats to porte;   -- la fonction (droits de l'appelant) écrit ; le cadenas refuse tout le reste ; jamais update ni delete
-- La garde des lignes (remplacer_lignes_facture, déclencheur jumeau) lit la table avec les droits de l'appelant : les robots qui remplacent des lignes la LISENT (comme 075).
grant select on public.affectations_achats to robot_reflets, indicateurs, robot_lecture;
do $$ begin
  execute 'grant usage on sequence ' || pg_get_serial_sequence('public.affectations_achats', 'ordre') || ' to porte';
end $$;
revoke all on public.v_affectation_endroits, public.v_affectation_lignes from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_affectation_endroits, public.v_affectation_lignes to porte;
do $$
declare f record;
begin
  -- Toutes les fonctions de ce fichier : retirées à tout le monde (007 rend « execute » à porte, n8n et indicateurs), puis rendues une à une.
  for f in select p.oid::regprocedure as sig from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('affecter_facture', 'affectation_au_dessus', 'bons_de_facture', 'bons_de_extraction', 'bons_centimes', 'facture_a_lignes_affectees',
                                'liste_categories_affectation', 'affectations_achats_garde', 'affectation_miroir_chantier', 'lignes_lues_affectees_garde', 'affectation_achats') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
  end loop;
end $$;
-- La personne (rôle porte) : la porte d'écriture, ses aides de lecture et le repère.
grant execute on function public.affecter_facture(uuid, text, text, text, uuid, integer, text, uuid, text, jsonb, bigint, uuid, text, uuid) to porte;
grant execute on function public.affectation_au_dessus(uuid, text, text, uuid) to porte;
grant execute on function public.bons_de_facture(uuid) to porte;
grant execute on function public.bons_de_extraction(jsonb, jsonb) to porte;
grant execute on function public.bons_centimes(jsonb) to porte;
-- Une fonction de liste fermée : exécutable par porte ET robot_reflets, comme toutes les fonctions de liste (règle du test 11 ; elle ne lit rien).
grant execute on function public.liste_categories_affectation() to porte, robot_reflets, indicateurs;
grant execute on function public.affectation_achats() to porte;
-- La garde des lignes et les cadenas (un déclencheur se lance sans le droit « exécuter », mais les fonctions qu'il appelle le demandent) : tous les rôles qui écrivent des lignes.
grant execute on function public.facture_a_lignes_affectees(uuid) to porte, robot_reflets, indicateurs, robot_lecture;
grant execute on function public.lignes_lues_affectees_garde() to porte, robot_reflets, indicateurs, robot_lecture;
grant execute on function public.affectations_achats_garde() to porte, robot_reflets, indicateurs;
grant execute on function public.affectation_miroir_chantier() to porte, robot_reflets, indicateurs;

-- ------------------------------------------------------------------ 13. Le registre, les listes, le mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('affectations_achats', 'source', null, null, false,
   'Où va une facture (chantier, Stock, Aucun chantier, partage) et ce que c''est (catégorie), posé par une personne sur toute la facture, un bon de livraison ou une ligne. Ajout seul : la réponse courante d''un endroit est sa dernière ligne ; écrite seulement par la fiche de la facture.',
   'Plusieurs lignes par endroit sont normales (ajout seul : chaque changement est une ligne de plus) ; la réponse courante est la ligne au plus grand ordre.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_id_fige('affectations_achats');
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Une facture s''affecte depuis sa fiche (chantier, Stock, catégorie), pas dans un tableau de données.'
 where objet = 'affectations_achats';
-- Ce que le cadenas refuse, le mode d'emploi le dit (le test 14 compare les deux) : aucune colonne ne se modifie (ajout seul).
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main)
select 'affectations_achats', c, 'saisi', 'non', 'Une réponse posée ne se modifie jamais : on en pose une nouvelle depuis la fiche de la facture.', true
  from unnest(array['facture_id', 'question', 'niveau', 'bon_numero', 'ligne_id', 'ligne_position', 'lignes_du_bon', 'reponse', 'chantier_id', 'categorie', 'parts', 'origine', 'archive_le']) c
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
