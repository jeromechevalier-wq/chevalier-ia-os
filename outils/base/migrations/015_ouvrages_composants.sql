-- 015 : les composants des ouvrages du futur « Devis 0.2.0 » (identifiant interne devisbase), décisions du 28/11/2026.
-- PLAN : pas encore appliquée à la base de la maison d'essai (geste fait plus tard, avec Jérôme).
--
-- Une table SOURCE (la personne est la source : « + » permis), rangée par espace comme toutes les autres :
--   ouvrages_composants : une ligne = « tel ouvrage contient telle quantité de tel article », dans le même espace
--                         (les deux clés étrangères portent sur (espace_id, id) : un article de B n'entre pas dans un ouvrage de A).
-- Les mêmes gardes que le Devis 0.1.0 (js/modules/devis/ouvrages.js), tenues par la base :
--   quantité > 0, 3 décimales au plus (et au plus 1 000 000 : garde-fou NOUVEAU contre une faute de frappe) ;
--   pas deux fois le même article actif dans un ouvrage ; au plus 30 composants actifs (MAX_COMPOSANTS = 30) ;
--   un composant n'est ni un ouvrage, ni une ligne de texte, ni un article désactivé ; « l'ouvrage » est bien de type ouvrage.
--   Profondeur 1 : un ouvrage ne peut jamais être composant, donc aucune boucle n'est possible (pas de recherche récursive).
-- Choix :
--   la colonne s'appelle « ordre » et PAS « rang » : « rang » est classé « sécurité » par remplir_mode_emploi (013), le mode d'emploi
--   la dirait « non modifiable » alors que la porte peut l'écrire. L'ordre n'est pas unique (réordonner sans conflit) ; l'écran trie
--   par ordre, cree_le.
--   Retirer un composant = actif = false (jamais de suppression, règle 6), comme articles_vente.actif.
--   Aucun prix ici : rien n'est recopié de l'article. Le prix d'un ouvrage se calcule par le SERVICE (calculerOuvrage), car le prix de
--   vente d'un composant dépend aussi de la marge et du mode des réglages du module, qui vivent dans Firestore : pas de vue ni de
--   fonction de prix dans la base (pas deux vérités).
--   Changer le type d'un ouvrage qui a encore des composants actifs : la base REFUSE ; elle ne les retire pas toute seule (pas
--   d'écriture cachée) : le service les retire d'abord, dans la même transaction.
-- Droits : porte lit, ajoute et modifie ; robot_reflets (n8n) et indicateurs LISENT seulement. Posés ici (015 sera jouée SEULE, sans
-- rejouer 007) ET dans la boucle de 007 (rejouée par tester.js).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.articles_vente') is null then raise exception '015 demande la migration 014 (articles_vente)'; end if;
end $$;

-- ------------------------------------------------------------------ 1. La table
create table if not exists public.ouvrages_composants (
  id uuid primary key default gen_random_uuid(),
  ouvrage_id uuid not null,
  composant_id uuid not null,
  quantite numeric not null,
  ordre integer not null default 1,
  actif boolean not null default true
);
select public.poser_socle('ouvrages_composants');
-- Clés étrangères APRÈS poser_socle (elles s'appuient sur l'unicité (espace_id, id) d'articles_vente) : le même espace est garanti.
alter table public.ouvrages_composants drop constraint if exists ouvrages_composants_ouvrage_fk;
alter table public.ouvrages_composants add constraint ouvrages_composants_ouvrage_fk
  foreign key (espace_id, ouvrage_id) references public.articles_vente (espace_id, id);
alter table public.ouvrages_composants drop constraint if exists ouvrages_composants_composant_fk;
alter table public.ouvrages_composants add constraint ouvrages_composants_composant_fk
  foreign key (espace_id, composant_id) references public.articles_vente (espace_id, id);
-- Toutes les colonnes contrôlées sont « not null » : aucune garde ne peut valoir NULL (et donc passer).
alter table public.ouvrages_composants drop constraint if exists ouvrages_composants_quantite_check;
alter table public.ouvrages_composants add constraint ouvrages_composants_quantite_check
  check (quantite > 0 and quantite <= 1000000 and quantite = round(quantite, 3));
alter table public.ouvrages_composants drop constraint if exists ouvrages_composants_ordre_check;
alter table public.ouvrages_composants add constraint ouvrages_composants_ordre_check check (ordre between 1 and 1000);
-- Ceinture en plus : une ligne ACTIVE (o, o) est déjà refusée par le déclencheur (composant_ouvrage) ; ceci tient aussi les lignes retirées.
alter table public.ouvrages_composants drop constraint if exists ouvrages_composants_pas_lui_meme;
alter table public.ouvrages_composants add constraint ouvrages_composants_pas_lui_meme check (ouvrage_id <> composant_id);
-- Pas deux fois le même article actif dans un ouvrage (comme 0.1.0) ; « dans quels ouvrages est cet article ».
create unique index if not exists ouvrages_composants_unique on public.ouvrages_composants (espace_id, ouvrage_id, composant_id) where actif;
create index if not exists ouvrages_composants_composant_idx on public.ouvrages_composants (espace_id, composant_id) where actif;

-- ------------------------------------------------------------------ 2. Les gardes des types (déclencheurs, refus P0001 avec un detail)
-- (a) Une ligne active : l'ouvrage est un ouvrage ; le composant n'est ni un ouvrage, ni du texte, ni désactivé ; 30 au plus.
-- Lecture et verrou dans la même requête : « for no key update » sur l'ouvrage (sérialise deux ajouts dans le même ouvrage et un
-- changement de type, sans gêner les clés étrangères des autres tables vers articles_vente), « for share » sur le composant
-- (un changement de son type attend la fin de cette transaction). Article introuvable (autre espace, invisible par la sécurité par
-- ligne) : on ne lève RIEN ici, la clé étrangère refuse ensuite.
create or replace function public.ouvrages_composants_coherents() returns trigger
language plpgsql as $$
declare v_type text; v_actif boolean;
begin
  if not new.actif then return new; end if;   -- une ligne retirée n'est plus regardée
  select a.type into v_type from public.articles_vente a where a.id = new.ouvrage_id for no key update;
  if found and v_type is distinct from 'ouvrage' then
    raise exception 'Cet article n''est pas un ouvrage : il ne peut pas avoir de composants' using errcode = 'P0001', detail = 'ouvrage_pas_ouvrage';
  end if;
  select a.type, a.actif into v_type, v_actif from public.articles_vente a where a.id = new.composant_id for share;
  if found then
    if v_type = 'ouvrage' then
      raise exception 'Un ouvrage ne peut pas être composant d''un ouvrage (un seul niveau)' using errcode = 'P0001', detail = 'composant_ouvrage';
    end if;
    if v_type = 'texte' then
      raise exception 'Une ligne de texte ne peut pas être composant d''un ouvrage' using errcode = 'P0001', detail = 'composant_texte';
    end if;
    if not v_actif then
      raise exception 'Cet article est désactivé : il ne peut pas devenir composant d''un ouvrage' using errcode = 'P0001', detail = 'composant_inactif';
    end if;
  end if;
  if (select count(*) from public.ouvrages_composants c where c.ouvrage_id = new.ouvrage_id and c.actif and c.id <> new.id) >= 30 then
    raise exception 'Un ouvrage a au plus 30 composants' using errcode = 'P0001', detail = 'ouvrage_trente_composants';
  end if;
  return new;
end $$;
drop trigger if exists ac_ouvrages_composants_coherents on public.ouvrages_composants;
create trigger ac_ouvrages_composants_coherents before insert or update of ouvrage_id, composant_id, actif on public.ouvrages_composants
  for each row execute function public.ouvrages_composants_coherents();

-- (b) Le type d'un article : un composant actif ne devient ni ouvrage ni texte ; un ouvrage qui a des composants actifs garde son type.
-- Aucun verrou explicite : la mise à jour tient déjà la ligne de l'article. Désactiver un article composant reste permis (0.1.0).
create or replace function public.articles_vente_ouvrage_coherent() returns trigger
language plpgsql as $$
begin
  if new.type is not distinct from old.type then return new; end if;
  if new.type in ('ouvrage', 'texte') and exists (select 1 from public.ouvrages_composants c where c.composant_id = new.id and c.actif) then
    if new.type = 'ouvrage' then
      raise exception 'Cet article est composant d''un ouvrage : il ne peut pas devenir un ouvrage' using errcode = 'P0001', detail = 'article_est_composant';
    end if;
    raise exception 'Cet article est composant d''un ouvrage : il ne peut pas devenir une ligne de texte' using errcode = 'P0001', detail = 'composant_texte';
  end if;
  if old.type = 'ouvrage' and exists (select 1 from public.ouvrages_composants c where c.ouvrage_id = new.id and c.actif) then
    raise exception 'Cet ouvrage a encore des composants : retirez-les avant de changer son type' using errcode = 'P0001', detail = 'ouvrage_garde_composants';
  end if;
  return new;
end $$;
drop trigger if exists ac_articles_vente_ouvrage_coherent on public.articles_vente;
create trigger ac_articles_vente_ouvrage_coherent before update of type on public.articles_vente
  for each row execute function public.articles_vente_ouvrage_coherent();

-- ------------------------------------------------------------------ 3. Registre, listes, par où, identifiant figé
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication) values
  ('ouvrages_composants', 'source', null, null, false, 'Les composants de chaque ouvrage du devis : quel article, quelle quantité, dans quel ordre.')
on conflict (nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication;

-- Écart volontaire au modèle 014 : PAS de poser_listes_fermees() ici. Elle retire, repose et revalide les contraintes de TOUTES les
-- tables (verrou exclusif sur chacune) : sur la vraie base, le plus gros risque de blocage, pour rien. On pose seulement les quatre
-- listes du socle (cree_par, modifie_par, archive_par, par_ou) sur la nouvelle table, et la liste des tables du journal.
select public.poser_listes_socle('ouvrages_composants');
select public.poser_liste_tables_journal();
select public.poser_par_ou('ouvrages_composants');
select public.poser_id_fige('ouvrages_composants');

-- ------------------------------------------------------------------ 4. Droits (les mêmes que la branche de la boucle de 007), AVANT le mode d'emploi
revoke all on public.ouvrages_composants from public, porte, robot_reflets, indicateurs;
grant select, insert, update on public.ouvrages_composants to porte;
grant select on public.ouvrages_composants to robot_reflets, indicateurs;

do $$
declare f text;
begin
  foreach f in array array['ouvrages_composants_coherents()', 'articles_vente_ouvrage_coherent()'] loop
    execute format('revoke all on function public.%s from public', f);
    execute format('grant execute on function public.%s to porte, robot_reflets, indicateurs', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 5. Le mode d'emploi : la table se crée avec « + » (la personne est la source)
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = true, phrase_sans_creer = null where objet = 'ouvrages_composants' and not creer;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
