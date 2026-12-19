-- 122 : la BASE de la Trésorerie « nouveau modèle » (brief T1, spec « fusion fournisseurs / clients », décisions 16, 30, 36, 37, 42 à 61). Un mouvement d'argent a un SENS (l'argent
-- sort : « fournisseur » ; l'argent entre : « client ») et AU PLUS UNE personne en face, désignée par une vraie clé : un fournisseur des Achats, une personne ou une organisation
-- du répertoire cœur (migration 120, préfixe « crmsql_ »). Les mouvements du vieux modèle (une société ou une facture des Achats) se lisent et se comptent exactement comme avant.
-- Ce n'est pas un écran : AUCUNE porte du serveur n'appelle encore la fonction neuve ; rien ne s'allume chez un client tant que la PR suivante (T2) n'existe pas.
-- Prérequis : 082 et 083 (Trésorerie), 050 (espaces), 087 (tresorerie_reprise_nom), 120 (les fiches crmsql_personnes et crmsql_organisations et leurs étiquettes).
--
-- Ce que fait ce fichier :
--   1. Quatre colonnes FACULTATIVES sur tresorerie_lignes, nulles pour toutes les lignes déjà là (aucune ligne ne change) : personne_id d'ABORD (c'est le repère de la reprise R7 de
--      082 : sa présence, une condition de STRUCTURE, dit « cette base a passé 122 » ; son nom et son existence ne changent jamais), puis sens, fournisseur_id, organisation_id.
--      Trois clés étrangères par (espace_id, id) : une fiche d'un autre espace est refusée par la base ; trois index partiels.
--   2. La vieille règle « une société OU une facture » (tresorerie_lignes_societe_ou_facture) est RETIRÉE ; elle est reprise, pour l'ancien modèle seulement, dans
--      tresorerie_lignes_modele_neuf (un mouvement du vieux modèle garde « une société ou une facture », n'a aucune colonne neuve ; un mouvement du nouveau modèle a un sens,
--      EXACTEMENT une personne en face, ni société ni facture). Aucune règle ne peut échouer sur l'existant (voir le test). Le rejeu de 082 ne la repose plus : 082 vérifie
--      d'abord que personne_id n'existe pas (reprise R7, « troisième reprise » de REGLES.md).
--   3. La vue tresorerie_v_echeances est redéfinie (create or replace) avec EXACTEMENT les mêmes colonnes (noms, types, ordre : sinon le rejeu de 082 échouerait) : le sens se lit sur
--      la ligne d'abord, le nom sur la bonne fiche, la famille (cotisations, TVA) et la marque « salaires » sur les étiquettes actives de la fiche. Lignes du vieux modèle :
--      expressions d'avant, mot pour mot. Jamais de jointure interne neuve : une ligne ne disparaît pas parce qu'un nom manque.
--   4. La fonction d'écriture neuve tresorerie_ajouter_mouvement (sans security definer, voie « écran » seulement, comme tresorerie_ajouter_ligne) : sens, une seule clé, montant, échéance.
--   5. Le commentaire « À SUPPRIMER pour les mouvements » sur tresorerie_societes (table gardée : le rejeu de 082 en dépend, et les dépenses qui reviennent s'en servent encore).
--   6. Droits de la fonction neuve (porte seulement), registre, mode d'emploi.
--
-- Refus de la fonction neuve : errcode P0001 et un code dans « detail » : acces_refuse, sens_invalide, avec_qui_obligatoire, avec_qui_unique, fiche_introuvable, fiche_archivee,
-- montant_invalide, date_obligatoire. Posés par les règles : tresorerie_par_fonction (écriture hors des fonctions).
--
-- À NE PAS FAIRE : retirer, renommer ou changer le corps de tresorerie_reprise_nom (087) ou de tresorerie_nom_simple (082) : trois index du répertoire cœur (120) en dépendent.
-- Ne JAMAIS jouer scripts/120-revenir.sql sans avoir joué AVANT scripts/122-revenir.sql : la vue des échéances lit les cinq tables crmsql_ avec les droits de porte ; sans eux, toute la trésorerie est illisible.
-- Pour T2 et T3 : ne pas recopier le bloc « update mode_emploi_objets … like 'tresorerie\_%' » d'ici (il effacerait la phrase « À SUPPRIMER » des sociétés) ; la fiche cherchée n'est pas verrouillée (for share) : une fiche archivée entre le contrôle et l'écriture reste possible, sans risque d'intégrité (le service de T2 peut tenir le verrou).
-- La reprise du classeur (087) et « relier » (101) joignent encore la société en jointure interne : un mouvement du nouveau modèle leur est INVISIBLE (jamais d'erreur).
-- Le serveur lit encore l'ancien modèle : tant que T2 n'est pas livrée, personne n'écrit de mouvement du nouveau modèle.
-- REJEU : rejouable (add column if not exists, contraintes retirées puis reposées, create or replace). Après un rejeu de 082 : rejouer 083 et la suite jusqu'à la 122 (082 refait l'ancienne
-- vue) ; après un rejeu de 007, de 085 ou de 099 : rejouer la 122 (007 redonne l'exécution à tous les rôles, 085 refait les droits). Tout rejeu complet va jusqu'à la DERNIÈRE migration.
-- Retour arrière : scripts/122-revenir.sql (remet la vue d'avant, retire le droit de la fonction ; colonnes, lignes et règles restent).
-- Prouvée par le test 122_tresorerie_modele_neuf.sql, par tester-tresorerie-rejeu.mjs (rejeu complet avec des données dedans) et par tests/base-tresorerie-modele.test.js.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.tresorerie_lignes') is null or to_regclass('public.tresorerie_v_echeances') is null or to_regprocedure('public.tresorerie_entrer()') is null then
    raise exception '122 demande les migrations 082 et 083 (Trésorerie)';
  end if;
  if to_regprocedure('public.espace_modele()') is null or to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null then
    raise exception '122 demande la migration 050';
  end if;
  if to_regprocedure('public.tresorerie_reprise_nom(text)') is null then
    raise exception '122 demande la migration 087 (tresorerie_reprise_nom)';
  end if;
  if to_regclass('public.crmsql_personnes') is null or to_regclass('public.crmsql_organisations') is null
     or to_regclass('public.crmsql_personnes_etiquettes') is null or to_regclass('public.crmsql_organisations_etiquettes') is null or to_regclass('public.crmsql_etiquettes') is null then
    raise exception '122 demande la migration 120';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Les quatre colonnes (personne_id EN PREMIER : c'est le repère de la reprise R7 de 082)
alter table public.tresorerie_lignes add column if not exists personne_id uuid;
alter table public.tresorerie_lignes add column if not exists sens text;
alter table public.tresorerie_lignes add column if not exists fournisseur_id uuid;
alter table public.tresorerie_lignes add column if not exists organisation_id uuid;

alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_fournisseur_fk;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_fournisseur_fk
  foreign key (espace_id, fournisseur_id) references public.fournisseurs (espace_id, id);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_personne_fk;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_personne_fk
  foreign key (espace_id, personne_id) references public.crmsql_personnes (espace_id, id);
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_organisation_fk;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_organisation_fk
  foreign key (espace_id, organisation_id) references public.crmsql_organisations (espace_id, id);
create index if not exists tresorerie_lignes_fournisseur_idx on public.tresorerie_lignes (espace_id, fournisseur_id) where fournisseur_id is not null;
create index if not exists tresorerie_lignes_personne_idx on public.tresorerie_lignes (espace_id, personne_id) where personne_id is not null;
create index if not exists tresorerie_lignes_organisation_idx on public.tresorerie_lignes (espace_id, organisation_id) where organisation_id is not null;

-- ------------------------------------------------------------------ 2. Les règles : la vieille « société OU facture » part, ses deux moitiés sont reprises
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_societe_ou_facture;
-- Au plus UNE clé neuve (les trois colonnes neuves seulement : une ligne d'avant pourrait avoir une société ET une facture, la règle « OU » ne l'interdisait pas).
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_un_seul_lien_neuf;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_un_seul_lien_neuf
  check (num_nonnulls(fournisseur_id, personne_id, organisation_id) <= 1);
-- Deux modèles qui s'excluent. Ancien : pas de sens, aucune clé neuve, une société OU une facture (la vieille règle, écrite ici). Nouveau : un sens, EXACTEMENT une clé, ni société ni facture.
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_modele_neuf;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_modele_neuf
  check ((sens is null and num_nonnulls(fournisseur_id, personne_id, organisation_id) = 0 and (societe_id is not null or facture_id is not null))
      or (sens is not null and num_nonnulls(fournisseur_id, personne_id, organisation_id) = 1 and societe_id is null and facture_id is null));
-- Les deux mêmes mots que la société (aucun mot de métier nouveau) : « fournisseur » = l'argent sort, « client » = l'argent entre.
select public.poser_contrainte_liste('tresorerie_lignes', 'tresorerie_lignes_sens_liste', 'sens is null or sens = any (array[''client'', ''fournisseur''])');
-- Décision 36 : pas de case « avoir » dans le nouveau modèle, le sens porte la direction.
alter table public.tresorerie_lignes drop constraint if exists tresorerie_lignes_avoir_neuf;
alter table public.tresorerie_lignes add constraint tresorerie_lignes_avoir_neuf check (sens is null or not avoir);

-- ------------------------------------------------------------------ 3. La vue des échéances : mêmes colonnes que 082, autres expressions
-- Le SENS : celui de la ligne d'abord (nouveau modèle), sinon celui de la société, sinon « fournisseur » (facture des Achats) : l'expression d'avant, enveloppée dans un coalesce.
-- La FAMILLE et les SALAIRES du nouveau modèle se lisent sur les étiquettes ACTIVES de la fiche (cotisations l'emporte sur tva ; salarie est indépendante) ; un mouvement vers un
-- fournisseur des Achats n'a pas d'étiquette à lire : famille « normal », salaires faux. Une étiquette retirée (actif faux) ne compte plus.
-- Le nom lu est celui d'AUJOURD'HUI de la fiche (décision 58) ; une fiche archivée garde son nom.
create or replace view public.tresorerie_v_echeances with (security_invoker = true) as
select x.*,
       (x.montant_signe is not null and x.montant_signe < 0) as a_payer,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation) as echeance_passee,
       (x.date_echeance is not null and x.date_echeance < public.tresorerie_aujourdhui() and not x.est_regle and not x.delegation
         and x.montant_signe is not null and x.montant_signe < 0) as en_retard,
       (x.date_echeance is null and not x.est_regle and not x.delegation and x.montant_signe is not null and x.montant_signe < 0) as sans_date_a_payer
  from (
    select e.id as echeance_id, e.ligne_id, l.societe_id, l.facture_id, l.origine,
           coalesce(s.nom, f.fournisseur, fo.nom, p.nom, o.nom) as nom,
           coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end) as sens,
           case when l.sens is not null then (case when et.cotisations then 'cotisations' when et.tva then 'tva' else 'normal' end)
                else case when l.societe_id is null then 'normal' else s.famille end end as famille,
           case when l.sens is not null then et.salarie
                else case when l.societe_id is null then false else s.salaires end end as salaires,
           coalesce(l.numero, f.numero) as numero,
           coalesce(l.date_piece, f.date_facture) as date_piece,
           coalesce(l.montant_ttc, f.montant_ttc) as montant_piece,
           coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) as montant,
           case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end as avoir,
           case when coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null then null
                else coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc))
                     * (case when (coalesce(l.sens, case when l.societe_id is null then 'fournisseur' else s.sens end)) = 'client' then 1 else -1 end)
                     * (case when (case when l.facture_id is not null then coalesce(f.type_document = 'avoir', false) else l.avoir end) then -1 else 1 end) end as montant_signe,
           e.date_lue, e.date_saisie, coalesce(e.date_saisie, e.date_lue) as date_echeance,
           (coalesce(e.date_saisie, e.date_lue) is null) as sans_date,
           date_trunc('month', coalesce(e.date_saisie, e.date_lue)::timestamp)::date as mois_echeance,
           date_trunc('month', e.regle_le::timestamp)::date as mois_reglement,
           e.regle_le, e.coche_le, e.moyen, (e.regle_le is not null) as est_regle,
           e.delegation, e.delegation_payee_le, (e.regle_le is not null or e.delegation_payee_le is not null) as est_solde,
           l.urgent, l.a_confirmer, e.rang, count(*) over (partition by e.ligne_id) as nb_parts,
           (coalesce(e.montant, coalesce(l.montant_ttc, f.montant_ttc)) is null) as sans_montant
      from public.tresorerie_echeances e
      join public.tresorerie_lignes l on l.id = e.ligne_id
      left join public.tresorerie_societes s on s.id = l.societe_id
      left join public.factures f on f.id = l.facture_id
      left join public.fournisseurs fo on fo.espace_id = l.espace_id and fo.id = l.fournisseur_id
      left join public.crmsql_personnes p on p.espace_id = l.espace_id and p.id = l.personne_id
      left join public.crmsql_organisations o on o.espace_id = l.espace_id and o.id = l.organisation_id
      left join lateral (
        select coalesce(bool_or(c.code = 'cotisations'), false) as cotisations,
               coalesce(bool_or(c.code = 'tva'), false) as tva,
               coalesce(bool_or(c.code = 'salarie'), false) as salarie
          from (select pe.espace_id, pe.etiquette_id from public.crmsql_personnes_etiquettes pe
                 where l.personne_id is not null and pe.espace_id = l.espace_id and pe.personne_id = l.personne_id and pe.actif
                union all
                select oe.espace_id, oe.etiquette_id from public.crmsql_organisations_etiquettes oe
                 where l.organisation_id is not null and oe.espace_id = l.espace_id and oe.organisation_id = l.organisation_id and oe.actif) lien
          join public.crmsql_etiquettes c on c.espace_id = lien.espace_id and c.id = lien.etiquette_id
      ) et on true
     where e.remplacee_le is null and l.archive_le is null
  ) x;

-- ------------------------------------------------------------------ 4. La fonction d'écriture neuve (modèle : tresorerie_ajouter_ligne de 082)
-- Un mouvement du nouveau modèle : un sens, EXACTEMENT une personne en face (fournisseur des Achats, personne ou organisation du répertoire), un montant, une échéance (rang 1 à la date
-- donnée, décision 17). Ni numéro, ni date de pièce, ni moyen de règlement (le dessin validé n'a aucune case « Réglé par »), ni avoir (le sens porte la direction).
-- Elle AVERTIT sans bloquer : échéance déjà passée. Une fiche archivée du répertoire est refusée (fiche_archivee).
create or replace function public.tresorerie_ajouter_mouvement(p_sens text, p_fournisseur_id uuid, p_personne_id uuid, p_organisation_id uuid, p_montant numeric, p_echeance date) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l uuid; v_e uuid; v_av jsonb := '[]'::jsonb; v_nb integer; v_archive timestamptz; v_trouvee boolean;
begin
  if p_sens is null or p_sens not in ('client', 'fournisseur') then
    perform public.tresorerie_refuser('sens_invalide', 'Dis si l''argent sort ou s''il entre');
  end if;
  v_nb := num_nonnulls(p_fournisseur_id, p_personne_id, p_organisation_id);
  if v_nb = 0 then perform public.tresorerie_refuser('avec_qui_obligatoire', 'Dis avec qui'); end if;
  if v_nb > 1 then perform public.tresorerie_refuser('avec_qui_unique', 'Une seule personne en face'); end if;
  if p_fournisseur_id is not null then
    if not exists (select 1 from public.fournisseurs f where f.id = p_fournisseur_id) then perform public.tresorerie_refuser('fiche_introuvable', 'Fiche introuvable'); end if;
  elsif p_personne_id is not null then
    select true, p.archive_le into v_trouvee, v_archive from public.crmsql_personnes p where p.id = p_personne_id;
    if v_trouvee is null then perform public.tresorerie_refuser('fiche_introuvable', 'Fiche introuvable'); end if;
    if v_archive is not null then perform public.tresorerie_refuser('fiche_archivee', 'Cette fiche est archivée'); end if;
  else
    select true, o.archive_le into v_trouvee, v_archive from public.crmsql_organisations o where o.id = p_organisation_id;
    if v_trouvee is null then perform public.tresorerie_refuser('fiche_introuvable', 'Fiche introuvable'); end if;
    if v_archive is not null then perform public.tresorerie_refuser('fiche_archivee', 'Cette fiche est archivée'); end if;
  end if;
  if p_montant is null or p_montant <= 0 or p_montant >= 10000000000 or p_montant <> round(p_montant, 2) then
    perform public.tresorerie_refuser('montant_invalide', 'Le montant doit être un nombre positif, avec au plus deux décimales');
  end if;
  if p_echeance is null then perform public.tresorerie_refuser('date_obligatoire', 'Donne la date de l''échéance'); end if;
  if p_echeance < public.tresorerie_aujourdhui() then
    v_av := public.tresorerie_avertir(v_av, 'date_passee', 'Cette date est déjà passée');
  end if;
  insert into public.tresorerie_lignes (sens, fournisseur_id, personne_id, organisation_id, montant_ttc, avoir, origine)
  values (p_sens, p_fournisseur_id, p_personne_id, p_organisation_id, round(p_montant, 2), false, 'saisie') returning id into v_l;
  insert into public.tresorerie_echeances (ligne_id, rang, date_saisie) values (v_l, 1, p_echeance) returning id into v_e;
  perform public.tresorerie_historiser('creer_ligne', v_l, v_e, null, null, null, null,
    jsonb_build_object('sens', p_sens, 'fournisseur_id', p_fournisseur_id, 'personne_id', p_personne_id, 'organisation_id', p_organisation_id,
                       'montant_ttc', round(p_montant, 2), 'date_echeance', p_echeance));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_l, v_av) || jsonb_build_object('echeance_id', v_e);
end $$;

-- ------------------------------------------------------------------ 5. « À SUPPRIMER » pour les mouvements (décisions 30 et 37) : la table reste (le rejeu de 082 en dépend, les dépenses qui reviennent s'en servent)
comment on table public.tresorerie_societes is
  'À SUPPRIMER pour les mouvements : ne plus l''utiliser ; elle ne sert plus qu''aux dépenses qui reviennent (décisions 30 et 37). Un mouvement du nouveau modèle désigne sa personne en face par une clé (fournisseur, personne ou organisation).';

-- ------------------------------------------------------------------ 6. Droits (posés un par un ; 007 les redonne à chaque rejeu : après un rejeu de 007, rejouer 122)
do $$
declare f text; r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  f := 'public.tresorerie_ajouter_mouvement(text, uuid, uuid, uuid, numeric, date)';
  execute format('revoke all on function %s from public', f);
  foreach r in array v_roles loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
  end loop;
  execute format('revoke all on function %s from porte', f);
  execute format('grant execute on function %s to porte', f);
end $$;

-- ------------------------------------------------------------------ 7. Registre, listes et mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
insert into public.registre_tables (nom_table, nature, verite_ou, robot, a_valider_par_jerome, explication, raison_sans_cle_metier) values
  ('tresorerie_societes', 'source', null, null, false,
   'À SUPPRIMER pour les mouvements : ne plus l''utiliser (décisions 30 et 37). Les sociétés de la trésorerie (clients et fournisseurs), un simple nom avec, si besoin, un lien vers un fournisseur des Achats : elle ne sert plus qu''aux dépenses qui reviennent. Écrites par les boutons du module seulement.',
   'Le nom d''une société est unique par espace (sans la casse), sans clé naturelle déclarée ; écrite par les fonctions du module.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_par_ou('tresorerie_lignes');
select public.poser_id_fige('tresorerie_lignes');

-- Les droits sont posés plus haut (remplir_mode_emploi lit ceux de la porte pour décider « modifiable ») ; les colonnes neuves passent à « non » comme toutes celles du module.
select public.remplir_mode_emploi();
update public.mode_emploi_objets set creer = false,
       phrase_sans_creer = 'La trésorerie se saisit par ses fenêtres, pas dans un tableau de données.'
 where objet like 'tresorerie\_%';
update public.mode_emploi_objets set
       phrase_sans_creer = 'La trésorerie se saisit par ses fenêtres, pas dans un tableau de données. À SUPPRIMER pour les mouvements : ne plus l''utiliser, elle ne sert plus qu''aux dépenses qui reviennent.'
 where objet = 'tresorerie_societes';
update public.mode_emploi_champs set modifiable = 'non', ecrit_a_la_main = true,
       phrase_cadenas = 'La trésorerie se modifie par ses fenêtres, jamais directement dans la base.'
 where objet like 'tresorerie\_%' and modifiable <> 'non';
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
