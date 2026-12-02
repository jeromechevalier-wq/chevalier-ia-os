-- 016 : le prix d'achat RÉEL des articles du futur « Devis 0.2.0 » (identifiant interne devisbase), décisions du 28/11/2026.
-- Noms rendus génériques le 28/11/2026 (PR 7a) : le type d'un article composé est « compose » (et non plus « ouvrage »), le refus
-- lien_article_compose (et non plus lien_article_ouvrage) ; messages affichés inchangés. La base d'essai installée avant passe par 018.
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste fait plus tard, avec Jérôme).
--
-- Une table SOURCE (la personne est la source : « + » permis), rangée par espace comme toutes les autres :
--   articles_vente_references : une ligne = « cet article de vente s'achète sous tel article de RÉFÉRENCE des Achats, avec telle
--                               conversion d'unité » (les deux clés étrangères portent sur (espace_id, id) : même espace garanti).
-- Deux VUES en lecture seule (security_invoker : chaque rôle ne voit que son espace, par la sécurité par ligne des tables) :
--   v_prix_achat_article_vente_lignes : le détail, une ligne par ligne de facture et par lien actif, prix ramené à l'unité de vente ;
--   v_prix_achat_article_vente        : une ligne par article de vente lié : dernier prix réel (date, fournisseur, facture), écart avec
--                                       la fiche, et la fenêtre de 6 mois (premier prix, minimum, moyenne pondérée, variation).
-- Choix :
--   On lie à un article de RÉFÉRENCE (articles_reference), jamais directement à un article d'un fournisseur : une référence regroupe
--   déjà les articles de plusieurs fournisseurs (rapprochements validés des Achats, avec leur propre coefficient), un seul lien suit
--   tous les fournisseurs. Un article de fournisseur pas encore rapproché ne donne donc aucun prix réel : il faut d'abord le
--   rapprocher dans les Achats (écran existant).
--   Pas de colonne « fournisseur » (il se lit dans la vue : celui de la dernière ligne de facture) ni « principale » : plusieurs
--   références par article sont permises, et le prix réel est la ligne de facture acceptée LA PLUS RÉCENTE, toutes références liées
--   et tous fournisseurs confondus (départage date_prix desc, ligne_id desc, comme les Achats).
--   Conversion d'unités : quantite_vente_par_reference = combien d'unités DE VENTE dans UNE unité de la référence. Sac de 25 kg vendu
--   au kg → 25 ; carton de 1,44 m² vendu au m² → 1.44 ; même unité → 1 (défaut). Prix par unité de vente = prix par unité de
--   référence / quantite_vente_par_reference. Ce sens (et pas l'inverse) pour que le nombre tapé soit celui de l'emballage, et exact
--   (1,44 et non 0,694444…). La conversion fournisseur → référence reste celle du rapprochement (coefficient, déjà appliqué dans
--   v_prix_articles). La colonne ne s'appelle PAS « coefficient » (elle dirait le sens inverse de celui du rapprochement) ni « rang »
--   (classé « sécurité » par remplir_mode_emploi, 013).
--   Retirer un lien = actif = false (jamais de suppression, règle 6), comme articles_vente_composants.actif.
--   Aucun prix dans cette table : rien n'est recopié des factures. LA BASE N'ÉCRIT JAMAIS LA FICHE (articles_vente.prix_achat) toute
--   seule : pas de déclencheur sur les factures, pas d'écriture cachée. Le service (devis-base.js, PR 5-2) la mettra à jour, sur
--   demande, à partir de dernier_prix.
--   Factures prises en compte : celles de v_prix_articles (006), et rien d'autre (une seule vérité, la même que les Achats et le
--   Pilotage) : factures ACCEPTÉES seulement (refusées, « à valider », rouvertes puis refusées : ignorées), pas les avoirs, lignes en
--   cours, rapprochement validé et en cours (une suggestion de l'IA non validée ne compte pas). Les factures acceptées puis ARCHIVÉES
--   comptent (archiver ne fait que ranger un vrai achat).
-- Droits : porte lit, ajoute et modifie ; robot_reflets (n8n) et indicateurs LISENT seulement (table et vues). Posés ici (016 sera
-- jouée SEULE, sans rejouer 007) ET dans la boucle de 007 (rejouée par tester.js).
-- Application sur la vraie base : UNE fois, avec le compte propriétaire des tables (le même que 001-015), en une transaction
-- (psql -1, lock_timeout=5s). Verrous sur les tables existantes à la 1re application : journal_modifications en AccessExclusive
-- (toute écriture de n8n attend la fin), articles_vente et articles_reference en ShareRowExclusive (les lectures passent). Au rejeu :
-- seulement journal_modifications. Si n8n écrit à cet instant, 016 attend 5 s puis s'annule sans rien appliquer : on relance.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.articles_vente') is null or to_regclass('public.v_prix_articles') is null then
    raise exception '016 demande les migrations 006 et 014';
  end if;
end $$;

-- 1re application seulement : on prend d'abord, sans rien tenir d'autre, tous les verrous forts dont la migration aura besoin
-- (le journal en premier). Ainsi la migration attend n8n sans rien lui bloquer (5 s au plus, puis elle s'annule sans rien appliquer),
-- au lieu de tenir articles_reference pendant qu'elle attend le journal (deux transactions qui s'attendent l'une l'autre : n8n écrit
-- articles_reference APRÈS le journal, par creer_article_reference et les déclencheurs des rapprochements de 005).
-- Dans un bloc « do » : tester.js joue les migrations sans transaction, où « lock table » seul serait refusé.
do $$ begin
  if to_regclass('public.articles_vente_references') is null then
    lock table public.journal_modifications in access exclusive mode;
    lock table public.articles_vente, public.articles_reference in share row exclusive mode;
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La table
create table if not exists public.articles_vente_references (
  id uuid primary key default gen_random_uuid(),
  article_vente_id uuid not null,
  article_reference_id uuid not null,
  quantite_vente_par_reference numeric not null default 1,
  actif boolean not null default true
);
select public.poser_socle('articles_vente_references');
-- Clés étrangères APRÈS poser_socle (elles s'appuient sur l'unicité (espace_id, id) des tables visées) : le même espace est garanti.
-- Ajoutées SEULEMENT si elles manquent (pas de « drop constraint ») : au rejeu, le drop d'une clé prendrait un verrou AccessExclusive
-- sur articles_vente et articles_reference et bloquerait même les lectures de n8n. Une définition changée plus tard demandera un
-- « drop » explicite, à un moment calme.
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.articles_vente_references'::regclass
                   and conname = 'articles_vente_references_article_fk') then
    alter table public.articles_vente_references add constraint articles_vente_references_article_fk
      foreign key (espace_id, article_vente_id) references public.articles_vente (espace_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conrelid = 'public.articles_vente_references'::regclass
                   and conname = 'articles_vente_references_reference_fk') then
    alter table public.articles_vente_references add constraint articles_vente_references_reference_fk
      foreign key (espace_id, article_reference_id) references public.articles_reference (espace_id, id);
  end if;
end $$;
-- Colonne « not null » : la garde ne peut pas valoir NULL (et donc passer). Au moins 0,000001 : aucune division par zéro dans les vues.
alter table public.articles_vente_references drop constraint if exists articles_vente_references_quantite_check;
alter table public.articles_vente_references add constraint articles_vente_references_quantite_check
  check (quantite_vente_par_reference > 0 and quantite_vente_par_reference <= 1000000
         and quantite_vente_par_reference = round(quantite_vente_par_reference, 6));
-- Pas deux fois le même couple actif ; « quels articles de vente suivent cette référence » (pour l'alerte de hausse, PR 5-3).
create unique index if not exists articles_vente_references_unique
  on public.articles_vente_references (espace_id, article_vente_id, article_reference_id) where actif;
create index if not exists articles_vente_references_reference_idx
  on public.articles_vente_references (espace_id, article_reference_id) where actif;

-- ------------------------------------------------------------------ 2. La garde des types (déclencheur, refus P0001 avec un detail)
-- Une ligne active : l'article de vente n'est ni un ouvrage (pas de prix d'achat propre, 014) ni une ligne de texte ; la référence
-- est active. Article ou référence introuvable (autre espace, invisible par la sécurité par ligne) : on ne lève RIEN ici, la clé
-- étrangère refuse ensuite. Type vide (article « non classé ») : permis.
-- Pas de verrou explicite (rien ne dépend d'une relecture ; la clé étrangère prend déjà son verrou de clé). Pas de déclencheur sur
-- articles_vente ni sur articles_reference (aucun verrou de plus sur des tables existantes) : un article déjà lié qui devient plus
-- tard ouvrage ou texte, ou une référence désactivée, ne sont pas bloqués. À la place, les VUES ignorent les ouvrages et les lignes
-- de texte, et le service (PR 5-2) retirera les liens d'un article qui devient ouvrage ou texte, dans la même transaction.
create or replace function public.articles_vente_references_coherentes() returns trigger
language plpgsql as $$
declare v_type text; v_actif boolean;
begin
  if not new.actif then return new; end if;   -- une ligne retirée n'est plus regardée
  select a.type into v_type from public.articles_vente a where a.id = new.article_vente_id;
  if found and v_type = 'compose' then
    raise exception 'Un ouvrage n''a pas de prix d''achat propre : on ne le relie pas à une référence d''achat'
      using errcode = 'P0001', detail = 'lien_article_compose';
  end if;
  if found and v_type = 'texte' then
    raise exception 'Une ligne de texte n''achète rien : on ne la relie pas à une référence d''achat'
      using errcode = 'P0001', detail = 'lien_article_texte';
  end if;
  select r.actif into v_actif from public.articles_reference r where r.id = new.article_reference_id;
  if found and not v_actif then
    raise exception 'Cette référence d''achat est désactivée : choisissez une référence active'
      using errcode = 'P0001', detail = 'lien_reference_inactive';
  end if;
  return new;
end $$;
-- Le déclencheur est sur la NOUVELLE table : aucun verrou sur une table existante.
drop trigger if exists ac_articles_vente_references_coherentes on public.articles_vente_references;
create trigger ac_articles_vente_references_coherentes
  before insert or update of article_vente_id, article_reference_id, actif on public.articles_vente_references
  for each row execute function public.articles_vente_references_coherentes();

-- ------------------------------------------------------------------ 3. Les vues du prix d'achat réel (lecture seule)
-- Le détail. On lit v_prix_articles (006) et rien d'autre (voir l'en-tête : factures acceptées seulement, archivées comprises, pas
-- les avoirs, rapprochement validé et en cours). Piège : quand un article du fournisseur n'est pas rapproché, v_prix_articles met
-- SON identifiant dans article_reference_id (coalesce) : d'où le filtre « p.rapproche ». Valeurs non arrondies (c'est le détail).
create or replace view public.v_prix_achat_article_vente_lignes with (security_invoker = true) as
select l.article_vente_id, l.id as lien_id, l.article_reference_id, p.article_reference, p.unite_reference,
       l.quantite_vente_par_reference,
       p.ligne_id, p.facture_id, p.date_prix, p.fournisseur_id, p.fournisseur, p.etablissement_id, p.nom_agence,
       p.article_fournisseur_id, p.reference_fournisseur, p.designation_fournisseur,
       p.montant_ht, p.prix_unite_reference,
       p.quantite_unite_reference * l.quantite_vente_par_reference as quantite_unite_vente,
       p.prix_unite_reference / l.quantite_vente_par_reference as prix_unite_vente
  from public.articles_vente_references l
  join public.articles_vente a on a.id = l.article_vente_id
                              and a.type is distinct from 'compose' and a.type is distinct from 'texte'
  join public.v_prix_articles p on p.article_reference_id = l.article_reference_id and p.rapproche
 where l.actif;

-- Le résumé : une ligne par article de vente (ni ouvrage ni texte) qui a au moins un lien actif ; un article lié sans aucune facture
-- a une ligne avec nb_lignes = 0 et des prix vides (l'écran dira « pas encore de facture »).
-- Écrit en UN SEUL passage (group by, array_agg(… order by …)[1], comme v_hausse_6_mois et v_comparaison_fournisseurs) et non avec
-- des « lateral » par article : la vue factures serait recalculée pour chaque article (mesuré sur une base jetable, 150 factures et
-- 80 articles liés : 12 ms en un passage, 230 à 420 ms avec les lateral) ; l'écran de la PR 5-2 lira toute une liste d'articles.
--   dernier            : la ligne la plus récente (date_prix desc, ligne_id desc) ;
--   fenêtre de 6 mois  : jour de Paris − 6 mois, exactement comme v_hausse_6_mois ; premier = la plus ancienne ligne de la fenêtre ;
--                        prix_moyen = moyenne pondérée (montant / quantité), comme v_comparaison_fournisseurs ;
--   variation_6_mois_pct : seulement avec au moins 2 lignes dans la fenêtre (comme v_hausse_6_mois), sur les valeurs NON arrondies
--                        (une vraie évolution de prix) ; « dernier » est aussi la dernière ligne de la fenêtre quand elle n'est pas vide ;
--   ecart_fiche_pct    : sur le dernier prix ARRONDI au centime : la fiche n'accepte que 2 décimales et le service y recopiera
--                        dernier_prix tel quel ; l'écart revient donc à 0 juste après la recopie (avec la valeur brute, un article à
--                        quelques centimes resterait en écart pour toujours) ; vide si la fiche n'a pas de prix ou s'il n'y a pas de facture ;
--   prix rendus arrondis au centime (round : au demi supérieur pour un nombre positif, comme logique.js) ;
--   compteurs en integer (un bigint arriverait en TEXTE dans le pilote PostgreSQL de Node).
-- Aucune constante de seuil : les 10 % de l'alerte sont un réglage (PR 5-3).
create or replace view public.v_prix_achat_article_vente with (security_invoker = true) as
select a.id as article_vente_id, a.libelle, a.unite, a.prix_achat as prix_achat_fiche,
       n.nb_references, coalesce(s.nb_lignes, 0) as nb_lignes,
       round(s.dernier_prix, 2) as dernier_prix, s.derniere_date, s.dernier_fournisseur_id, s.dernier_fournisseur, s.derniere_facture_id,
       round(100 * (round(s.dernier_prix, 2) - a.prix_achat) / nullif(a.prix_achat, 0), 2) as ecart_fiche_pct,
       coalesce(s.nb_lignes_6_mois, 0) as nb_lignes_6_mois, s.premiere_date_6_mois,
       round(s.premier_prix_6_mois, 2) as premier_prix_6_mois, round(s.prix_min_6_mois, 2) as prix_min_6_mois,
       round(s.montant_6_mois / nullif(s.quantite_6_mois, 0), 2) as prix_moyen_6_mois,
       case when s.nb_lignes_6_mois >= 2
            then round(100 * (s.dernier_prix - s.premier_prix_6_mois) / nullif(s.premier_prix_6_mois, 0), 2) end as variation_6_mois_pct
  from public.articles_vente a
  join (select l.article_vente_id, count(*)::integer as nb_references
          from public.articles_vente_references l where l.actif group by l.article_vente_id) n on n.article_vente_id = a.id
  left join (
    select d.article_vente_id, count(*)::integer as nb_lignes,
           (array_agg(d.prix_unite_vente order by d.date_prix desc, d.ligne_id desc))[1] as dernier_prix,
           max(d.date_prix) as derniere_date,
           (array_agg(d.fournisseur_id order by d.date_prix desc, d.ligne_id desc))[1] as dernier_fournisseur_id,
           (array_agg(d.fournisseur order by d.date_prix desc, d.ligne_id desc))[1] as dernier_fournisseur,
           (array_agg(d.facture_id order by d.date_prix desc, d.ligne_id desc))[1] as derniere_facture_id,
           (count(*) filter (where d.dans_6_mois))::integer as nb_lignes_6_mois,
           min(d.date_prix) filter (where d.dans_6_mois) as premiere_date_6_mois,
           (array_agg(d.prix_unite_vente order by d.date_prix, d.ligne_id) filter (where d.dans_6_mois))[1] as premier_prix_6_mois,
           min(d.prix_unite_vente) filter (where d.dans_6_mois) as prix_min_6_mois,
           sum(d.montant_ht) filter (where d.dans_6_mois) as montant_6_mois,
           sum(d.quantite_unite_vente) filter (where d.dans_6_mois) as quantite_6_mois
      from (select x.*, x.date_prix >= (((now() at time zone 'Europe/Paris')::date - interval '6 months')::date) as dans_6_mois
              from public.v_prix_achat_article_vente_lignes x) d
     group by d.article_vente_id
  ) s on s.article_vente_id = a.id
 where a.type is distinct from 'compose' and a.type is distinct from 'texte';

-- 050 : les lignes de structure s'écrivent dans l'espace modèle (structure_debut / structure_fin, 001).
select public.structure_debut();
-- ------------------------------------------------------------------ 4. Registre et listes (les vues ne vont pas au registre : il ne cite que des tables)
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication) values
  ('articles_vente_references', 'source', null, null, false,
   'Le lien entre un article de vente (devis) et les articles de référence des Achats qui donnent son prix d''achat réel, avec la conversion d''unité.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication;

-- Comme 015 : PAS de poser_listes_fermees() ici (elle repose les contraintes de TOUTES les tables, verrou exclusif sur chacune).
-- On pose seulement les quatre listes du socle sur la nouvelle table, et la liste des tables du journal.
select public.poser_listes_socle('articles_vente_references');
select public.poser_liste_tables_journal();
select public.poser_par_ou('articles_vente_references');
select public.poser_id_fige('articles_vente_references');

-- ------------------------------------------------------------------ 5. Droits (les mêmes que la branche de la boucle de 007), AVANT le mode d'emploi
revoke all on public.articles_vente_references from public, porte, robot_reflets, indicateurs;
grant select, insert, update on public.articles_vente_references to porte;
grant select on public.articles_vente_references to robot_reflets, indicateurs;
revoke all on public.v_prix_achat_article_vente_lignes, public.v_prix_achat_article_vente from public, porte, robot_reflets, indicateurs;
grant select on public.v_prix_achat_article_vente_lignes, public.v_prix_achat_article_vente to porte, robot_reflets, indicateurs;

do $$ begin
  revoke all on function public.articles_vente_references_coherentes() from public;
  grant execute on function public.articles_vente_references_coherentes() to porte, robot_reflets, indicateurs;
end $$;

-- ------------------------------------------------------------------ 6. Le mode d'emploi : la table se crée avec « + » (la personne est la source)
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = true, phrase_sans_creer = null where objet = 'articles_vente_references' and not creer;

select public.structure_fin();
do $$ begin perform set_config('app.utilisateur', '', false); end $$;
