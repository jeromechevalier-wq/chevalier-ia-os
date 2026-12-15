-- 090 : « Demander des suggestions à l'IA » par le serveur (plus de n8n) + le tri préalable des lignes qui ne sont pas des articles (PR A, brief SIA du 13/12/2026, §13 et §14).
-- INSTALLÉE en production (base du premier client) le 13/12/2026 (juste après 089 ; sauvegarde faite avant, une seule transaction, accord du propriétaire). Une migration installée ne change plus : seuls les commentaires ont été mis à jour.
-- Numéro 090 : 089 est pris par la « relecture à fond ». Aucune ligne existante n'est lue ni réécrite ; aucune fonction « security definer » ; aucune fonction existante n'est modifiée ni supprimée.
--
-- Ce que fait ce fichier :
--   1. Trois tables neuves, hors de tout métier (noms génériques) : `suggestions_ia_passes` (une passe = un clic « Demander des suggestions », avec son bail, sa vague en cours, ses compteurs et son plafond d'argent),
--      `suggestions_ia_lots` (un lot = un appel à l'IA : essai, coût engagé AVANT l'appel puis coût réel, jetons) et `suggestions_ia_lots_articles` (les articles du lot, pour pouvoir joindre).
--      Une seule passe « en cours » par espace : garanti par un index unique partiel. Une passe finie ne repart jamais (garde).
--   2. Trois colonnes à la FIN de la table `rapprochements_articles_tous` (raison_ia, confiance_ia, passe_ia_id), toutes nulles pour l'existant. La vue `rapprochements_articles` n'est PAS élargie (004 la refait
--      à chaque rejeu) : une vue neuve `v_suggestions_ia_raisons` donne ce que l'écran lira (en lecture de secours).
--   3. Le tri préalable : cinq colonnes sur `articles_fournisseur` (nature_proposee, nature_origine, nature_raison, nature_confiance, nature_choisie), `fournisseurs.vend`, la vue `v_articles_nature` ; la nature en
--      vigueur est coalesce(nature_choisie, nature_proposee, 'article'). Une PERSONNE écrit nature_choisie (choisir_nature_article) ; la règle et l'IA n'écrivent que nature_proposee (proposer_nature_article),
--      jamais par-dessus un choix de personne ni une proposition déjà là.
--   4. Les fonctions : articles_a_suggerer (les articles libres, le plus lourd d'abord, jamais regardés d'abord), contexte_suggestion (références, exemples validés, refus), suggerer_groupe_ia (enveloppe de
--      suggerer_groupe_rapprochement de 042, qui n'est ni recopiée ni modifiée), articles_a_trier_nature, proposer_nature_article, choisir_nature_article.
--   5. Deux vues de lecture : v_suggestions_ia_couts (coût par passe et par mois, lu sur les lots), v_suggestions_ia_raisons.
-- Droits : `porte` seulement (écran et assistants) ; n8n (robot_reflets), les indicateurs et les robots du Courrier : AUCUN droit sur les tables neuves. La ligne de coût `couts_ia` est écrite par la voie `robot_lecture`
-- (058), dans une autre transaction.
-- ATTENTION APRÈS UN REJEU DE 007 : elle redonne des droits à robot_reflets et indicateurs sur toutes les tables ; rejouer 090 ensuite (ses « revoke » les retirent).
-- Rejouable. Retour arrière : scripts/090-revenir.sql (aucune ligne n'est effacée).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.suggerer_groupe_rapprochement(text, text, jsonb, text, uuid)') is null
     or to_regprocedure('public.references_pour_suggestion()') is null
     or to_regclass('public.v_td_articles_poids') is null or to_regclass('public.v_td_prix_lignes') is null
     or to_regclass('public.suggestions_refusees') is null or to_regclass('public.couts_ia') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.articles_fournisseur'::regclass and attname = 'nom_court' and not attisdropped)
     or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '090 demande les migrations 005, 035, 040, 042, 044, 058 et 062';
  end if;
end $$;

-- Le verrou du journal d'abord (la liste des tables du journal est refaite plus bas).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.journal_modifications in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Les tables
create table if not exists public.suggestions_ia_passes (
  id uuid primary key default gen_random_uuid(),
  lancee_par text not null check (char_length(btrim(lancee_par)) > 0 and char_length(lancee_par) <= 254),
  etat text not null default 'en_cours',
  bail_expire_le timestamptz not null,
  vague_fin_le timestamptz,
  plafond_eur numeric(10,2) not null check (plafond_eur > 0),
  modele text not null check (char_length(btrim(modele)) between 1 and 120),
  articles_total integer not null default 0 check (articles_total >= 0),
  lots_total integer not null default 0 check (lots_total >= 0),
  groupes integer not null default 0 check (groupes >= 0),
  articles_proposes integer not null default 0 check (articles_proposes >= 0),
  ecartes integer not null default 0 check (ecartes >= 0),
  hors_articles integer not null default 0 check (hors_articles >= 0),
  confiance_basse integer not null default 0 check (confiance_basse >= 0),
  limite_atteinte boolean not null default false,
  lignes_triees integer not null default 0 check (lignes_triees >= 0),
  fin_le timestamptz
);
select public.poser_socle('suggestions_ia_passes');
comment on table public.suggestions_ia_passes is 'Une passe de suggestions de l''IA (un clic sur « Demander des suggestions à l''IA ») : son état, son bail, ses compteurs et son plafond d''argent. Une seule passe en cours par espace.';
comment on column public.suggestions_ia_passes.lancee_par is 'L''adresse e-mail vérifiée de la personne qui a lancé la passe (jamais lue dans la demande).';
comment on column public.suggestions_ia_passes.etat is 'en_cours, terminee, plafond (plafond d''argent atteint), arretee (par une personne), abandonnee (bail expiré, close), erreur (l''IA a refusé la demande).';
comment on column public.suggestions_ia_passes.bail_expire_le is 'Le bail : tant qu''il n''est pas expiré, la passe est tenue ; renouvelé à chaque vague.';
comment on column public.suggestions_ia_passes.vague_fin_le is 'Fin prévue de la vague en cours (nul : aucune vague en cours) : une seule vague à la fois par passe.';
comment on column public.suggestions_ia_passes.plafond_eur is 'Le plafond d''argent de cette passe, en euros.';
comment on column public.suggestions_ia_passes.modele is 'Le modèle d''IA demandé pour cette passe.';
comment on column public.suggestions_ia_passes.articles_total is 'Nombre d''articles à regarder au lancement.';
comment on column public.suggestions_ia_passes.lignes_triees is 'Nombre de lignes classées en frais ou charge par le code (tri préalable) au lancement de la passe.';
comment on column public.suggestions_ia_passes.lots_total is 'Nombre de lots estimé au lancement.';
comment on column public.suggestions_ia_passes.groupes is 'Groupes proposés par l''IA et écrits.';
comment on column public.suggestions_ia_passes.articles_proposes is 'Articles fournisseurs rangés dans un groupe proposé.';
comment on column public.suggestions_ia_passes.ecartes is 'Propositions écartées (hors format, déjà refusées, article déjà pris).';
comment on column public.suggestions_ia_passes.hors_articles is 'Lignes laissées de côté parce qu''elles ne sont pas des articles (frais, charges).';
comment on column public.suggestions_ia_passes.confiance_basse is 'Groupes proposés avec une confiance basse.';
comment on column public.suggestions_ia_passes.limite_atteinte is 'Vrai si plus de 5 000 articles étaient libres : seuls les plus achetés ont été regardés.';
comment on column public.suggestions_ia_passes.fin_le is 'Quand la passe s''est terminée (nul : en cours).';
select public.poser_contrainte_liste('suggestions_ia_passes', 'suggestions_ia_passes_etat_liste', 'etat = any (array[''en_cours'', ''terminee'', ''plafond'', ''arretee'', ''abandonnee'', ''erreur''])');
create unique index if not exists suggestions_ia_une_en_cours on public.suggestions_ia_passes (espace_id) where etat = 'en_cours';
create index if not exists suggestions_ia_passes_date_idx on public.suggestions_ia_passes (espace_id, cree_le desc);

create table if not exists public.suggestions_ia_lots (
  id uuid primary key default gen_random_uuid(),
  passe_id uuid not null,
  rang integer not null check (rang >= 1),
  essai integer not null default 1 check (essai between 1 and 3),
  etat text not null default 'reserve',
  source_ref text not null check (char_length(source_ref) between 1 and 120),
  cout_engage_eur numeric(14,8) not null default 0 check (cout_engage_eur >= 0),
  cout_eur numeric(14,8) check (cout_eur is null or cout_eur >= 0),
  taux_usd_eur numeric(12,6) check (taux_usd_eur is null or taux_usd_eur > 0),
  date_taux date,
  jetons_entree integer check (jetons_entree is null or jetons_entree >= 0),
  jetons_sortie integer check (jetons_sortie is null or jetons_sortie >= 0),
  duree_ms integer check (duree_ms is null or duree_ms >= 0),
  nb_groupes integer not null default 0 check (nb_groupes >= 0),
  reponse_coupee boolean not null default false,
  reserve_le timestamptz not null default now()
);
select public.poser_socle('suggestions_ia_lots');
alter table public.suggestions_ia_lots drop constraint if exists suggestions_ia_lots_passe_fk;
alter table public.suggestions_ia_lots add constraint suggestions_ia_lots_passe_fk foreign key (espace_id, passe_id) references public.suggestions_ia_passes (espace_id, id);
create unique index if not exists suggestions_ia_lots_rang_unique on public.suggestions_ia_lots (espace_id, passe_id, rang, essai);
comment on table public.suggestions_ia_lots is 'Un lot = un appel à l''IA pour une passe : son essai, l''argent engagé AVANT l''appel puis le coût réel, les jetons. Le coût d''un article ou d''un groupe se lit ici (coût du lot).';
comment on column public.suggestions_ia_lots.passe_id is 'La passe de suggestions à laquelle ce lot appartient.';
comment on column public.suggestions_ia_lots.rang is 'Numéro d''ordre du lot dans la passe.';
comment on column public.suggestions_ia_lots.essai is 'Numéro de l''essai (un lot qui n''a pas abouti est refait, deux essais au plus par article).';
comment on column public.suggestions_ia_lots.etat is 'reserve (appel en cours), fait, a_refaire (l''IA n''a pas répondu), abandonne.';
comment on column public.suggestions_ia_lots.source_ref is 'Référence passe/rang/essai, la même que celle de la ligne de coût (couts_ia).';
comment on column public.suggestions_ia_lots.cout_engage_eur is 'L''argent réservé AVANT l''appel (un appel parti compte toujours, même sans réponse).';
comment on column public.suggestions_ia_lots.cout_eur is 'Le coût réel donné par le service d''IA, en euros (nul si le service ne l''a pas donné : jamais inventé).';
comment on column public.suggestions_ia_lots.taux_usd_eur is 'Le taux de conversion dollar en euro utilisé pour ce coût.';
comment on column public.suggestions_ia_lots.date_taux is 'La date de ce taux.';
comment on column public.suggestions_ia_lots.jetons_entree is 'Jetons envoyés à l''IA.';
comment on column public.suggestions_ia_lots.jetons_sortie is 'Jetons rendus par l''IA.';
comment on column public.suggestions_ia_lots.duree_ms is 'Durée de l''appel, en millisecondes.';
comment on column public.suggestions_ia_lots.nb_groupes is 'Groupes écrits à partir de ce lot.';
comment on column public.suggestions_ia_lots.reponse_coupee is 'Vrai si la réponse a été coupée par la limite de jetons (les lignes complètes sont gardées).';
comment on column public.suggestions_ia_lots.reserve_le is 'Quand le lot a été réservé.';
select public.poser_contrainte_liste('suggestions_ia_lots', 'suggestions_ia_lots_etat_liste', 'etat = any (array[''reserve'', ''fait'', ''a_refaire'', ''abandonne''])');

create table if not exists public.suggestions_ia_lots_articles (
  id uuid primary key default gen_random_uuid(),
  lot_id uuid not null,
  passe_id uuid not null,
  article_fournisseur_id uuid not null
);
select public.poser_socle('suggestions_ia_lots_articles');
alter table public.suggestions_ia_lots_articles drop constraint if exists suggestions_ia_lots_articles_lot_fk;
alter table public.suggestions_ia_lots_articles add constraint suggestions_ia_lots_articles_lot_fk foreign key (espace_id, lot_id) references public.suggestions_ia_lots (espace_id, id);
alter table public.suggestions_ia_lots_articles drop constraint if exists suggestions_ia_lots_articles_article_fk;
alter table public.suggestions_ia_lots_articles add constraint suggestions_ia_lots_articles_article_fk foreign key (espace_id, article_fournisseur_id) references public.articles_fournisseur (espace_id, id);
alter table public.suggestions_ia_lots_articles drop constraint if exists suggestions_ia_lots_articles_passe_fk;
alter table public.suggestions_ia_lots_articles add constraint suggestions_ia_lots_articles_passe_fk foreign key (espace_id, passe_id) references public.suggestions_ia_passes (espace_id, id);
create unique index if not exists suggestions_ia_lots_articles_unique on public.suggestions_ia_lots_articles (espace_id, lot_id, article_fournisseur_id);
create index if not exists suggestions_ia_lots_articles_passe_idx on public.suggestions_ia_lots_articles (espace_id, passe_id, article_fournisseur_id);
comment on table public.suggestions_ia_lots_articles is 'Les articles de fournisseur d''un lot de suggestions (pour joindre : combien a coûté cet article, quand a-t-il été regardé pour la dernière fois).';
comment on column public.suggestions_ia_lots_articles.lot_id is 'Le lot.';
comment on column public.suggestions_ia_lots_articles.passe_id is 'La passe du lot (recopiée pour les lectures rapides).';
comment on column public.suggestions_ia_lots_articles.article_fournisseur_id is 'L''article de fournisseur regardé dans ce lot.';

-- Les gardes : une passe se crée par l'écran ou un assistant ; une passe finie ne repart jamais (jamais un état « en_cours » rouvert).
create or replace function public.suggestions_ia_passes_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant();
begin
  if tg_op = 'INSERT' then
    if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt']) then
      raise exception 'suggestions_ia : ce chemin ne lance aucune passe (écran ou assistant seulement)' using errcode = 'P0001', detail = 'suggestion_voie_refusee';
    end if;
    if new.etat <> 'en_cours' then
      raise exception 'suggestions_ia : une passe naît en cours' using errcode = 'P0001', detail = 'suggestion_etat_refuse';
    end if;
    return new;
  end if;
  if old.etat <> 'en_cours' and new.etat is distinct from old.etat then
    raise exception 'suggestions_ia : une passe finie ne repart jamais' using errcode = 'P0001', detail = 'suggestion_passe_finie';
  end if;
  if new.lancee_par is distinct from old.lancee_par or new.plafond_eur is distinct from old.plafond_eur or new.modele is distinct from old.modele then
    raise exception 'suggestions_ia : qui a lancé la passe, son plafond et son modèle ne changent jamais' using errcode = 'P0001', detail = 'suggestion_passe_figee';
  end if;
  return new;
end $$;
revoke all on function public.suggestions_ia_passes_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_suggestions_ia_passes_garde on public.suggestions_ia_passes;
create trigger ba_suggestions_ia_passes_garde before insert or update on public.suggestions_ia_passes for each row execute function public.suggestions_ia_passes_garde();

-- ------------------------------------------------------------------ 2. Les colonnes : la raison de l'IA sur le rapprochement, la nature d'un article
alter table public.rapprochements_articles_tous add column if not exists raison_ia text;
alter table public.rapprochements_articles_tous add column if not exists confiance_ia text;
alter table public.rapprochements_articles_tous add column if not exists passe_ia_id uuid;
comment on column public.rapprochements_articles_tous.raison_ia is 'La raison courte donnée par l''IA pour cette suggestion (160 caractères au plus) ; nulle pour une suggestion d''un autre chemin ou d''avant.';
comment on column public.rapprochements_articles_tous.confiance_ia is 'La confiance de l''IA : haute, moyenne ou basse ; nulle si inconnue.';
comment on column public.rapprochements_articles_tous.passe_ia_id is 'La passe de suggestions qui a proposé ce rapprochement ; nulle si inconnue.';
alter table public.rapprochements_articles_tous drop constraint if exists rapprochements_articles_tous_passe_ia_fk;
alter table public.rapprochements_articles_tous add constraint rapprochements_articles_tous_passe_ia_fk foreign key (espace_id, passe_ia_id) references public.suggestions_ia_passes (espace_id, id);
create index if not exists rapprochements_articles_tous_passe_ia_idx on public.rapprochements_articles_tous (espace_id, passe_ia_id) where passe_ia_id is not null;
select public.poser_contrainte_liste('rapprochements_articles_tous', 'rapprochements_articles_tous_raison_ia_liste', 'raison_ia is null or (char_length(raison_ia) between 1 and 160)');
select public.poser_contrainte_liste('rapprochements_articles_tous', 'rapprochements_articles_tous_confiance_ia_liste', 'confiance_ia is null or confiance_ia = any (array[''haute'', ''moyenne'', ''basse''])');

alter table public.articles_fournisseur add column if not exists nature_proposee text;
alter table public.articles_fournisseur add column if not exists nature_origine text;
alter table public.articles_fournisseur add column if not exists nature_raison text;
alter table public.articles_fournisseur add column if not exists nature_confiance text;
alter table public.articles_fournisseur add column if not exists nature_choisie text;
alter table public.fournisseurs add column if not exists vend text;
comment on column public.articles_fournisseur.nature_proposee is 'Ce que la règle ou l''IA propose quand la ligne n''est pas un article : frais ou charge ; nul = article.';
comment on column public.articles_fournisseur.nature_origine is 'Qui a proposé cette nature : regle (le code) ou ia.';
comment on column public.articles_fournisseur.nature_raison is 'La raison courte de cette proposition (160 caractères au plus).';
comment on column public.articles_fournisseur.nature_confiance is 'La confiance de la proposition ; haute seulement (au moindre doute, la ligne reste un article).';
comment on column public.articles_fournisseur.nature_choisie is 'Le choix d''une PERSONNE : article, frais ou charge. Jamais écrit, changé ni effacé par une règle ou par l''IA.';
comment on column public.fournisseurs.vend is 'Ce que vend ce fournisseur : materiaux, services ou les_deux ; nul = inconnu (traité comme les_deux). Aucun écran ne l''écrit encore.';
select public.poser_contrainte_liste('articles_fournisseur', 'articles_fournisseur_nature_proposee_liste', 'nature_proposee is null or nature_proposee = any (array[''frais'', ''charge''])');
select public.poser_contrainte_liste('articles_fournisseur', 'articles_fournisseur_nature_origine_liste', 'nature_origine is null or nature_origine = any (array[''regle'', ''ia''])');
select public.poser_contrainte_liste('articles_fournisseur', 'articles_fournisseur_nature_confiance_liste', 'nature_confiance is null or nature_confiance = ''haute''');
select public.poser_contrainte_liste('articles_fournisseur', 'articles_fournisseur_nature_choisie_liste', 'nature_choisie is null or nature_choisie = any (array[''article'', ''frais'', ''charge''])');
select public.poser_contrainte_liste('articles_fournisseur', 'articles_fournisseur_nature_raison_liste', 'nature_raison is null or char_length(nature_raison) between 1 and 160');
select public.poser_contrainte_liste('fournisseurs', 'fournisseurs_vend_liste', 'vend is null or vend = any (array[''materiaux'', ''services'', ''les_deux''])');

-- ------------------------------------------------------------------ 3. Les vues de lecture
create or replace view public.v_articles_nature with (security_invoker = true) as
select a.id as article_fournisseur_id,
       coalesce(a.nature_choisie, a.nature_proposee, 'article') as nature,
       case when a.nature_choisie is not null then 'personne' else a.nature_origine end as origine,
       a.nature_raison as raison,
       (a.nature_choisie is not null) as choisie_par_une_personne
  from public.articles_fournisseur a;

create or replace view public.v_suggestions_ia_raisons with (security_invoker = true) as
select r.article_fournisseur_id, r.article_reference_id, r.raison_ia, r.confiance_ia, r.passe_ia_id
  from public.rapprochements_articles_tous r
 where r.archive_le is null and r.suggere_par_ia;

create or replace view public.v_suggestions_ia_couts with (security_invoker = true) as
select p.id as passe_id, date_trunc('month', p.cree_le at time zone 'Europe/Paris')::date as mois, p.cree_le, p.etat,
       count(l.id)::integer as nb_lots,
       coalesce(sum(l.cout_eur), 0)::numeric as cout_eur,
       count(l.id) filter (where l.cout_eur is null and l.etat = 'fait')::integer as lots_cout_inconnu
  from public.suggestions_ia_passes p
  left join public.suggestions_ia_lots l on l.passe_id = p.id and l.espace_id = p.espace_id
 group by p.id, p.cree_le, p.etat;

-- ------------------------------------------------------------------ 4. Les fonctions
-- Les articles libres (aucun rapprochement en cours : un article dont la paire est refusée redevient libre, 040), de nature « article », les plus lourds d'abord ; jamais regardés d'abord (§13 C4.5).
-- Le poids est celui de l'écran Articles : v_td_articles_poids, sur la période de l'espace (044). Hors des lots déjà pris dans la passe p_passe (réservés, faits, abandonnés, ou deux fois à refaire).
create or replace function public.articles_a_suggerer(p_limite integer default 5000, p_passe uuid default null)
returns table(article_fournisseur_id uuid, fournisseur text, fournisseur_court text, reference text, designation text, nom_court text, unite text, unite_normalisee text,
              prix_unitaire_ht numeric, nb_lignes integer, depense_ht numeric, regarde_le timestamptz)
language sql stable
set search_path = public, pg_temp as $$
  with dernier_prix as (
    select distinct on (l.article_fournisseur_id) l.article_fournisseur_id as aid, l.prix_net
      from public.v_td_prix_lignes l
     where l.article_fournisseur_id is not null
     order by l.article_fournisseur_id, l.date_prix desc, l.ligne_id
  ), regarde as (
    select la.article_fournisseur_id as aid, max(l.reserve_le) as le
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where l.etat = 'fait' group by la.article_fournisseur_id
  ), pris as (
    select la.article_fournisseur_id as aid
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat in ('reserve', 'fait', 'abandonne')
    union
    select la.article_fournisseur_id
      from public.suggestions_ia_lots_articles la join public.suggestions_ia_lots l on l.id = la.lot_id and l.espace_id = la.espace_id
     where p_passe is not null and la.passe_id = p_passe and l.etat = 'a_refaire'
     group by la.article_fournisseur_id having count(*) >= 2
  )
  select a.id, f.nom::text, f.nom_court::text, a.reference::text, a.designation::text, a.nom_court::text, a.unite::text, a.unite_normalisee::text,
         dp.prix_net::numeric, coalesce(w.nb_factures_12_mois, 0)::integer, coalesce(w.achete_ht_12_mois, 0)::numeric, rg.le
    from public.articles_fournisseur a
    join public.fournisseurs f on f.id = a.fournisseur_id
    left join public.v_td_articles_poids w on w.article_fournisseur_id = a.id
    left join dernier_prix dp on dp.aid = a.id
    left join regarde rg on rg.aid = a.id
   where not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
     and coalesce(a.nature_choisie, a.nature_proposee, 'article') = 'article'
     and a.id not in (select aid from pris)
   order by rg.le nulls first, coalesce(w.achete_ht_12_mois, 0) desc, coalesce(w.nb_factures_12_mois, 0) desc, a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

-- Ce que l'IA voit en plus des articles : les références existantes, des exemples de groupes VALIDÉS par une personne, les paires refusées des articles du lot.
create or replace function public.contexte_suggestion(p_articles uuid[])
returns jsonb language sql stable
set search_path = public, pg_temp as $$
  select jsonb_build_object(
    'references', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'nom', r.nom, 'unite_reference', r.unite_reference, 'nb_membres', r.nb_membres)) from public.references_pour_suggestion() r), '[]'::jsonb),
    'exemples', coalesce((
      select jsonb_agg(x.g order by x.nb desc, x.nom) from (
        select ar.nom, count(*) as nb, jsonb_build_object('nom', ar.nom, 'unite_reference', ar.unite_reference,
               'membres', (select coalesce(jsonb_agg(jsonb_build_object('designation', a.designation, 'unite', a.unite, 'coefficient', r2.coefficient)), '[]'::jsonb)
                             from (select r3.* from public.rapprochements_articles r3 where r3.article_reference_id = ar.id and r3.valide_le is not null order by r3.article_fournisseur_id limit 6) r2
                             join public.articles_fournisseur a on a.id = r2.article_fournisseur_id)) as g
          from public.articles_reference ar join public.rapprochements_articles r on r.article_reference_id = ar.id and r.valide_le is not null
         where ar.actif group by ar.id, ar.nom, ar.unite_reference having count(*) >= 2 order by count(*) desc, ar.nom limit 60) x), '[]'::jsonb),
    'refus', coalesce((select jsonb_agg(jsonb_build_object('article_fournisseur_id', s.article_fournisseur_id, 'article_reference_id', s.article_reference_id, 'reference_nom', ar.nom))
                         from public.suggestions_refusees s join public.articles_reference ar on ar.id = s.article_reference_id
                        where s.article_fournisseur_id = any (coalesce(p_articles, '{}'))), '[]'::jsonb))
$$;

-- Écrit un groupe proposé par l'IA avec sa raison et sa confiance : enveloppe de suggerer_groupe_rapprochement (042, appelée telle quelle : tous ses contrôles, son balai, ses réponses).
create or replace function public.suggerer_groupe_ia(p_nom text, p_unite_reference text, p_membres jsonb, p_raison text, p_confiance text, p_passe_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_res jsonb; v_ref uuid; v_ids uuid[];
begin
  if p_raison is null or char_length(p_raison) not between 1 and 160 or p_raison ~ '[[:cntrl:]]' then
    raise exception 'Suggestion de l''IA : la raison est obligatoire (160 caractères au plus, sans caractère de contrôle)' using errcode = 'P0001', detail = 'raison_invalide';
  end if;
  if p_confiance is null or p_confiance <> all (array['haute', 'moyenne', 'basse']) then
    raise exception 'Suggestion de l''IA : la confiance est haute, moyenne ou basse' using errcode = 'P0001', detail = 'confiance_invalide';
  end if;
  if not exists (select 1 from public.suggestions_ia_passes p where p.id = p_passe_id and p.etat = 'en_cours') then
    raise exception 'Suggestion de l''IA : cette passe n''est pas en cours' using errcode = 'P0001', detail = 'passe_non_en_cours';
  end if;
  v_res := public.suggerer_groupe_rapprochement(p_nom, p_unite_reference, p_membres, p_qui, p_qui_id);
  if coalesce((v_res ->> 'ecrits')::integer, 0) > 0 then
    select a.id into v_ref from public.articles_reference a where a.nom_normalise = public.normaliser_texte(p_nom);
    select array_agg((m ->> 'article_fournisseur_id')::uuid) into v_ids from jsonb_array_elements(p_membres) m;
    -- Seulement les lignes écrites par CET appel (créées dans cette transaction), jamais une suggestion plus ancienne.
    update public.rapprochements_articles_tous set raison_ia = p_raison, confiance_ia = p_confiance, passe_ia_id = p_passe_id
     where article_reference_id = v_ref and article_fournisseur_id = any (v_ids) and archive_le is null and valide_le is null and suggere_par_ia and passe_ia_id is null and cree_le = now();
  end if;
  return v_res;
end $$;

-- Le tri préalable (T2) : les articles libres qui n'ont encore aucune nature, avec ce qu'il faut pour juger sans IA (le code décide).
create or replace function public.articles_a_trier_nature(p_limite integer default 5000)
returns table(article_fournisseur_id uuid, designation text, vend text, nb_lignes integer, nb_lignes_sans_quantite_ni_prix integer)
language sql stable
set search_path = public, pg_temp as $$
  select a.id, a.designation::text, f.vend::text,
         (select count(*)::integer from public.lignes_facture l where l.article_fournisseur_id = a.id),
         (select count(*)::integer from public.lignes_facture l where l.article_fournisseur_id = a.id and l.quantite is null and l.prix_unitaire_ht is null)
    from public.articles_fournisseur a join public.fournisseurs f on f.id = a.fournisseur_id
   where a.nature_choisie is null and a.nature_proposee is null
     and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = a.id)
   order by a.id
   limit least(greatest(coalesce(p_limite, 5000), 1), 5000)
$$;

-- Écrit une PROPOSITION de nature (règle ou IA). Jamais par-dessus un choix de personne, jamais par-dessus une proposition déjà là, jamais sur un article déjà rapproché. Rend vrai si écrit.
create or replace function public.proposer_nature_article(p_article uuid, p_nature text, p_origine text, p_raison text, p_confiance text default 'haute')
returns boolean language plpgsql
set search_path = public, pg_temp as $$
declare v_n integer;
begin
  if p_nature is null or p_nature <> all (array['frais', 'charge']) or p_origine is null or p_origine <> all (array['regle', 'ia'])
     or p_raison is null or char_length(p_raison) not between 1 and 160 or p_raison ~ '[[:cntrl:]]' or p_confiance is distinct from 'haute' then
    raise exception 'Nature d''un article : proposition invalide' using errcode = 'P0001', detail = 'nature_invalide';
  end if;
  update public.articles_fournisseur set nature_proposee = p_nature, nature_origine = p_origine, nature_raison = p_raison, nature_confiance = p_confiance
   where id = p_article and nature_choisie is null and nature_proposee is null
     and not exists (select 1 from public.rapprochements_articles r where r.article_fournisseur_id = p_article);
  get diagnostics v_n = row_count;
  return v_n = 1;
end $$;

-- Le choix d'une PERSONNE (S29) : article, frais ou charge. Écrit ; le déclencheur du socle journalise (qui, par où, avant, après) ; la proposition de la règle ou de l'IA reste gardée à côté.
create or replace function public.choisir_nature_article(p_article uuid, p_nature text, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare v_avant public.articles_fournisseur%rowtype;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Nature d''un article : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_nature is null or p_nature <> all (array['article', 'frais', 'charge']) then
    raise exception 'Nature d''un article : article, frais ou charge' using errcode = 'P0001', detail = 'nature_invalide';
  end if;
  if not public.est_personne_valide(p_qui) then
    raise exception 'Nature d''un article : le choix est fait par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
  end if;
  select * into v_avant from public.articles_fournisseur a where a.id = p_article for update;
  if not found then
    raise exception 'Article introuvable' using errcode = 'P0001', detail = 'article_introuvable';
  end if;
  if v_avant.nature_choisie is not distinct from p_nature then
    return jsonb_build_object('article_fournisseur_id', p_article, 'nature', p_nature, 'inchange', true);
  end if;
  update public.articles_fournisseur set nature_choisie = p_nature where id = p_article;
  -- L'écriture est journalisée par le déclencheur du socle (qui, par où, avant et après).
  return jsonb_build_object('article_fournisseur_id', p_article, 'nature', p_nature);
end $$;

-- Le cadenas de la nature choisie et du « ce fournisseur vend » (relecture Fable de la PR 1132, I7) : seule une PERSONNE, par l'écran ou un assistant, les change (jamais n8n, jamais un robot,
-- jamais l'IA). Un déclencheur sans « security definer ».
create or replace function public.articles_nature_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant();
begin
  if new.nature_choisie is distinct from old.nature_choisie then
    if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'])
       or not public.est_personne_valide(current_setting('app.utilisateur', true)) then
      raise exception 'Nature d''un article : le choix est fait par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
    end if;
  end if;
  return new;
end $$;
create or replace function public.fournisseurs_vend_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_par_ou text := public.par_ou_courant();
begin
  if new.vend is distinct from old.vend then
    if v_par_ou is null or v_par_ou <> all (array['ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt'])
       or not public.est_personne_valide(current_setting('app.utilisateur', true)) then
      raise exception 'Ce que vend un fournisseur : le choix est fait par une personne' using errcode = 'P0001', detail = 'personne_obligatoire';
    end if;
  end if;
  return new;
end $$;
revoke all on function public.articles_nature_garde(), public.fournisseurs_vend_garde() from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
drop trigger if exists ba_articles_nature_garde on public.articles_fournisseur;
create trigger ba_articles_nature_garde before update of nature_choisie on public.articles_fournisseur for each row execute function public.articles_nature_garde();
drop trigger if exists ba_fournisseurs_vend_garde on public.fournisseurs;
create trigger ba_fournisseurs_vend_garde before update of vend on public.fournisseurs for each row execute function public.fournisseurs_vend_garde();

-- ------------------------------------------------------------------ 5. Les droits (rôle par rôle)
revoke all on public.suggestions_ia_passes, public.suggestions_ia_lots, public.suggestions_ia_lots_articles from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select, insert, update on public.suggestions_ia_passes, public.suggestions_ia_lots to porte;
grant select, insert on public.suggestions_ia_lots_articles to porte;
revoke all on public.v_articles_nature, public.v_suggestions_ia_raisons, public.v_suggestions_ia_couts from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_articles_nature, public.v_suggestions_ia_raisons, public.v_suggestions_ia_couts to porte;
revoke all on function public.articles_a_suggerer(integer, uuid), public.contexte_suggestion(uuid[]), public.suggerer_groupe_ia(text, text, jsonb, text, text, uuid, text, uuid),
  public.articles_a_trier_nature(integer), public.proposer_nature_article(uuid, text, text, text, text), public.choisir_nature_article(uuid, text, text, uuid) from public, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant execute on function public.articles_a_suggerer(integer, uuid), public.contexte_suggestion(uuid[]), public.suggerer_groupe_ia(text, text, jsonb, text, text, uuid, text, uuid),
  public.articles_a_trier_nature(integer), public.proposer_nature_article(uuid, text, text, text, text), public.choisir_nature_article(uuid, text, text, uuid) to porte;

-- ------------------------------------------------------------------ 6. Le registre
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('suggestions_ia_passes', 'source', null, null, false,
   'Une passe de suggestions de l''IA (un clic sur « Demander des suggestions à l''IA ») : qui l''a lancée, son état, son bail, ses compteurs et son plafond d''argent. Une seule passe en cours à la fois.',
   'Une passe est identifiée par son identifiant ; plusieurs passes par jour sont normales.'),
  ('suggestions_ia_lots', 'source', null, null, false,
   'Un lot d''articles envoyé à l''IA pour une passe : essai, argent engagé puis coût réel, jetons. Sert à dire combien a coûté un article ou un groupe.',
   'Un lot est identifié par sa passe, son rang et son essai.'),
  ('suggestions_ia_lots_articles', 'source', null, null, false,
   'Les articles de fournisseur contenus dans un lot de suggestions (pour retrouver le coût et la date du dernier regard).',
   'Un article peut figurer dans plusieurs lots de plusieurs passes ; la clé est (lot, article).')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;

select public.poser_listes_socle('suggestions_ia_passes');
select public.poser_listes_socle('suggestions_ia_lots');
select public.poser_listes_socle('suggestions_ia_lots_articles');
select public.poser_liste_tables_journal();
select public.poser_par_ou('suggestions_ia_passes');
select public.poser_par_ou('suggestions_ia_lots');
select public.poser_par_ou('suggestions_ia_lots_articles');
select public.poser_id_fige('suggestions_ia_passes');
select public.poser_id_fige('suggestions_ia_lots');
select public.poser_id_fige('suggestions_ia_lots_articles');

select public.remplir_mode_emploi();
-- Les cadenas de la passe : qui l'a lancée, son plafond et son modèle ne changent jamais ; son état ne repart plus une fois finie (garde suggestions_ia_passes_garde). Les compteurs
-- et les lots sont écrits par le service, jamais saisis dans un tableau de données.
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Fixé au lancement de la passe : il ne change plus.'
 where objet = 'suggestions_ia_passes' and champ in ('lancee_par', 'plafond_eur', 'modele');
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'Une passe terminée, arrêtée ou close ne repart jamais : on en lance une nouvelle.'
 where objet = 'suggestions_ia_passes' and champ = 'etat';
update public.mode_emploi_champs set modifiable = 'oui', ecrit_a_la_main = true, phrase_cadenas = null
 where objet = 'suggestions_ia_lots' and champ in ('rang', 'source_ref');
update public.mode_emploi_objets set creer = false, phrase_sans_creer = 'Les suggestions de l''IA se demandent par le bouton « Demander des suggestions à l''IA », pas dans un tableau de données.'
 where objet in ('suggestions_ia_passes', 'suggestions_ia_lots', 'suggestions_ia_lots_articles');
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
select public.preparer_espaces();
