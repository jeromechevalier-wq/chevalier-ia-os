-- 101 : Trésorerie, T2 : les DOUBLONS POSSIBLES entre une facture reçue par les Achats et une ligne saisie à la main (ou une dépense qui revient, ou une ligne reprise du classeur).
-- PAS ENCORE INSTALLÉE. Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace concerné prévenu.
-- Prérequis : 087 (tresorerie_reprise_nom, le nom sans accents) et la colonne tresorerie_societes.fournisseur_id (082 / 084) : SANS ELLES, LA MIGRATION S'ARRÊTE AVEC UNE ERREUR CLAIRE
-- et ne change rien.
-- À REJOUER APRÈS UN REJEU DE 007 (les droits), 082, 083, 084, 085, 087 OU 099 (ils reposent la liste des actions de l'historique sans « relier » ni « pas_doublon », et 007 les anciens droits).
-- Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--
-- Ce que fait ce fichier (et RIEN d'autre) :
--   1. La liste des actions de l'historique : celle de 087, plus « relier » et « pas_doublon ».
--   2. Une table, tresorerie_pas_doublons : les paires de lignes qu'une personne a déclarées « Ce sont deux factures » (ajout seul ; ligne_a < ligne_b, une seule fois par paire et par espace).
--      Fermée à la routine du pont et au robot de copie : la règle restrictive ne s'ouvre qu'à l'écran (tresorerie_acces_ecran(), personne listée), en lecture comme en écriture.
--   3. tresorerie_meme_societe(ligne des Achats, autre ligne) : LA règle « même société », écrite UNE fois (lue par la recherche des doublons du serveur et par tresorerie_relier) :
--      la société de l'autre ligne est de sens « fournisseur », ET elle est reliée au fournisseur de la facture (fournisseur_id) OU porte le même nom sans accents (tresorerie_reprise_nom),
--      ET l'état « avoir » est le même des deux côtés.
--   4. tresorerie_relier(ligne des Achats, autre ligne) : « C'est la même ». On GARDE la ligne des Achats (numéro, date et montant restent lus dans les Achats, rien n'est recopié) ; le paiement
--      de l'autre ligne passe sur elle (date de paiement, case cochée et qui l'a cochée tels quels, moyen, délégation) ; l'autre ligne est RETIRÉE (jamais supprimée : « Remettre » la rend) ;
--      la ligne gardée est figée (la routine n'y touche plus) ; une ligne d'historique « relier » de chaque côté. Les trois effets ont été validés par le propriétaire (15/12/2026).
--   5. tresorerie_pas_doublon(ligne, ligne) : « Ce sont deux factures » : la paire est notée (ordre indifférent, rejouable), une ligne d'historique « pas_doublon » de chaque côté
--      à la première fois seulement.
--   Les deux gestes s'ouvrent par tresorerie_entrer() (rôle porte, voie écran, personne listée) et se ferment par tresorerie_sortir() ; aucune n'appelle une autre fonction qui entre ou sort
--   (seule l'aide interne tresorerie_decouper_interne est appelée). Droits : rôle porte seulement ; aucun robot ; jamais de suppression.
--
-- Refus (P0001, « detail ») : acces_refuse, ligne_introuvable, ligne_retiree, meme_ligne, relier_pas_achats, relier_autre_invalide, relier_autre_societe, relier_deja_engagee,
-- relier_montant_non_lu, relier_sans_echeance, relier_parts_invalides (au lieu du parts_invalides du découpage), paire_invalide. Retour arrière : scripts/101-revenir.sql (retire les deux gestes, n'efface rien). Prouvée par le test 99b_tresorerie_doublons.sql (et 51, 56, 01, 14, 83).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.tresorerie_reprise_nom(text)') is null
     or not exists (select 1 from pg_attribute a where a.attrelid = to_regclass('public.tresorerie_societes') and a.attname = 'fournisseur_id' and not a.attisdropped)
     or to_regprocedure('public.tresorerie_decouper_interne(uuid,jsonb,text)') is null then
    raise exception '101 demande la migration 087 (et le module Trésorerie, 082 à 085) : installe-la d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La liste des actions de l'historique (celle de 087, plus relier et pas_doublon)
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_action_liste',
  'action = any (array[''creer_societe'', ''modifier_societe'', ''creer_ligne'', ''corriger'', ''retirer'', ''remettre'', ''regler'', ''remettre_a_payer'', ''changer_date'', ''decouper'', '
  '''redecouper'', ''urgent'', ''delegation'', ''delegation_payee'', ''solde'', ''repetition'', ''arreter_repetition'', ''defaire'', ''regler_depart'', ''retrait_auto'', ''remise_auto'', ''date_lue'', '
  '''fusionner_societes'', ''modifier_repetition'', ''generer_ligne'', ''reprise'', ''relier'', ''pas_doublon''])');

-- ------------------------------------------------------------------ 2. Les paires « Ce sont deux factures » (ajout seul)
create table if not exists public.tresorerie_pas_doublons (
  id uuid primary key default gen_random_uuid(),
  ligne_a uuid not null,
  ligne_b uuid not null
);
select public.poser_socle('tresorerie_pas_doublons', true, false);
comment on table public.tresorerie_pas_doublons is 'Les paires de lignes de la trésorerie qu''une personne a déclarées « Ce sont deux factures » : elles ne sont plus proposées comme doublons possibles. Ajout seul ; ni montant, ni nom.';
comment on column public.tresorerie_pas_doublons.ligne_a is 'La plus petite des deux lignes (ordre des identifiants : la paire s''écrit une seule fois, quel que soit l''ordre du geste).';
comment on column public.tresorerie_pas_doublons.ligne_b is 'La plus grande des deux lignes.';
alter table public.tresorerie_pas_doublons drop constraint if exists tresorerie_pas_doublons_ligne_a_fk;
alter table public.tresorerie_pas_doublons add constraint tresorerie_pas_doublons_ligne_a_fk foreign key (espace_id, ligne_a) references public.tresorerie_lignes (espace_id, id);
alter table public.tresorerie_pas_doublons drop constraint if exists tresorerie_pas_doublons_ligne_b_fk;
alter table public.tresorerie_pas_doublons add constraint tresorerie_pas_doublons_ligne_b_fk foreign key (espace_id, ligne_b) references public.tresorerie_lignes (espace_id, id);
alter table public.tresorerie_pas_doublons drop constraint if exists tresorerie_pas_doublons_ordre;
alter table public.tresorerie_pas_doublons add constraint tresorerie_pas_doublons_ordre check (ligne_a < ligne_b);
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.tresorerie_pas_doublons'::regclass and conname = 'tresorerie_pas_doublons_paire_unique') then
    alter table public.tresorerie_pas_doublons add constraint tresorerie_pas_doublons_paire_unique unique (espace_id, ligne_a, ligne_b);
  end if;
end $$;
create index if not exists tresorerie_pas_doublons_ligne_b_idx on public.tresorerie_pas_doublons (espace_id, ligne_b);
select public.poser_listes_socle('tresorerie_pas_doublons');
-- Le cadenas du module (corps en vigueur : 084) : seulement par une fonction du module (marque app.tresorerie_porte), jamais par un robot.
drop trigger if exists ab_tresorerie_garde on public.tresorerie_pas_doublons;
create trigger ab_tresorerie_garde before insert or update on public.tresorerie_pas_doublons for each row execute function public.tresorerie_garde();
drop trigger if exists tresorerie_pas_doublons_ajout_seul on public.tresorerie_pas_doublons;
create trigger tresorerie_pas_doublons_ajout_seul before update or delete on public.tresorerie_pas_doublons for each row execute function public.ajout_seul();
-- La règle restrictive : l'ÉCRAN seulement (personne listée), en lecture comme en écriture. Ni la routine du pont, ni le robot de copie.
drop policy if exists tresorerie_acces_ouvert on public.tresorerie_pas_doublons;
create policy tresorerie_acces_ouvert on public.tresorerie_pas_doublons as restrictive for all to public
  using (public.tresorerie_acces_ecran()) with check (public.tresorerie_acces_ecran());

-- ------------------------------------------------------------------ 3. « Même société » : LA règle, écrite une seule fois
-- Vraie si : p_ligne_achats est une ligne des Achats (facture_id posé) ; la société de p_ligne_autre est de sens « fournisseur » ; elle est reliée au fournisseur de la facture
-- (fournisseur_id) OU a le même nom sans accents que le fournisseur lu sur la facture ; et l'état « avoir » est le même (avoir de la facture = type_document « avoir »). Faux sinon (jamais nul).
create or replace function public.tresorerie_meme_societe(p_ligne_achats uuid, p_ligne_autre uuid) returns boolean
language sql stable security invoker
set search_path = public, pg_temp as $$
  select coalesce((
    select s.sens = 'fournisseur'
           and ((s.fournisseur_id is not null and s.fournisseur_id = f.fournisseur_id)
                or (public.tresorerie_reprise_nom(s.nom) <> '' and public.tresorerie_reprise_nom(s.nom) = public.tresorerie_reprise_nom(f.fournisseur)))
           and b.avoir = coalesce(f.type_document = 'avoir', false)
      from public.tresorerie_lignes a
      join public.factures f on f.id = a.facture_id
      join public.tresorerie_lignes b on b.id = p_ligne_autre
      join public.tresorerie_societes s on s.id = b.societe_id
     where a.id = p_ligne_achats), false)
$$;

-- ------------------------------------------------------------------ 4. « C'est la même (relier) »
create or replace function public.tresorerie_relier(p_ligne_achats uuid, p_ligne_autre uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.tresorerie_entrer();
  v_a public.tresorerie_lignes%rowtype;
  v_b public.tresorerie_lignes%rowtype;
  v_ea public.tresorerie_echeances%rowtype;
  v_eb public.tresorerie_echeances%rowtype;
  v_nb_a integer;
  v_nb_b integer;
  v_parts jsonb;
  v_r jsonb;
  v_av jsonb := '[]'::jsonb;
  v_i integer := 0;
  v_id uuid;
  v_raison text := 'Reliée à la facture reçue par les Achats';
  v_detail text;
begin
  if p_ligne_achats is null or p_ligne_autre is null then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if p_ligne_achats = p_ligne_autre then perform public.tresorerie_refuser('meme_ligne', 'Choisis deux lignes différentes'); end if;
  -- Les deux lignes verrouillées dans l'ordre des identifiants (comme tresorerie_fusionner_societes) : deux gestes croisés ne s'attendent pas l'un l'autre.
  perform 1 from public.tresorerie_lignes where id in (p_ligne_achats, p_ligne_autre) order by id for update;
  -- Puis leurs parts actives (même ordre), AVANT tout contrôle et toute lecture : un paiement noté en même temps attend la fin du geste.
  perform 1 from public.tresorerie_echeances where ligne_id in (p_ligne_achats, p_ligne_autre) and remplacee_le is null order by id for update;
  select * into v_a from public.tresorerie_lignes where id = p_ligne_achats;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  select * into v_b from public.tresorerie_lignes where id = p_ligne_autre;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_a.archive_le is not null or v_b.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_a.origine <> 'achats' or v_a.facture_id is null then
    perform public.tresorerie_refuser('relier_pas_achats', 'La première ligne doit être une facture reçue par les Achats');
  end if;
  -- Le montant de la facture n'a pas été lu : la ligne gardée n'aurait aucun montant.
  if (select f.montant_ttc from public.factures f where f.id = v_a.facture_id) is null then
    perform public.tresorerie_refuser('relier_montant_non_lu', 'La facture n''a pas pu être lue : complète-la dans les Achats, puis relie.');
  end if;
  if v_b.facture_id is not null or v_b.origine = 'achats' then
    perform public.tresorerie_refuser('relier_autre_invalide', 'La seconde ligne doit être une ligne saisie, reprise ou une dépense qui revient');
  end if;
  if not public.tresorerie_meme_societe(p_ligne_achats, p_ligne_autre) then
    perform public.tresorerie_refuser('relier_autre_societe', 'Les deux lignes ne sont pas de la même société');
  end if;
  -- La ligne des Achats déjà « engagée » (une part payée, une délégation, ou déjà découpée) : on ne mélange pas deux paiements.
  select count(*) into v_nb_a from public.tresorerie_echeances e where e.ligne_id = p_ligne_achats and e.remplacee_le is null;
  if v_nb_a <> 1 or exists (select 1 from public.tresorerie_echeances e where e.ligne_id = p_ligne_achats and e.remplacee_le is null
                                                                   and (e.regle_le is not null or e.delegation or e.delegation_payee_le is not null)) then
    perform public.tresorerie_refuser('relier_deja_engagee', 'La facture des Achats a déjà un paiement noté : la liaison est refusée. Retire à la main la ligne en trop.');
  end if;
  select count(*) into v_nb_b from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null;
  if v_nb_b = 0 then
    perform public.tresorerie_refuser('relier_sans_echeance', 'La ligne saisie n''a aucune part à reprendre : la liaison est refusée.');
  end if;

  if v_nb_b = 1 then
    -- a. Une seule part : l'échéance de la ligne des Achats prend SUR PLACE le paiement et la date de l'autre ligne (la date lue sur la facture est gardée).
    select * into v_ea from public.tresorerie_echeances e where e.ligne_id = p_ligne_achats and e.remplacee_le is null for update;
    select * into v_eb from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null;
    -- Une date ou un moyen absents de la ligne saisie ne vident pas ceux de la ligne des Achats.
    update public.tresorerie_echeances
       set date_saisie = coalesce(v_eb.date_saisie, v_ea.date_saisie), regle_le = v_eb.regle_le, coche_le = v_eb.coche_le, coche_par = v_eb.coche_par,
           moyen = coalesce(v_eb.moyen, v_ea.moyen), delegation = v_eb.delegation, delegation_payee_le = v_eb.delegation_payee_le
     where id = v_ea.id;
    perform public.tresorerie_historiser('relier', p_ligne_achats, v_ea.id, null, null, null,
      jsonb_build_object('date_saisie', v_ea.date_saisie, 'regle_le', v_ea.regle_le, 'coche_le', v_ea.coche_le, 'coche_par', v_ea.coche_par, 'moyen', v_ea.moyen,
                         'delegation', v_ea.delegation, 'delegation_payee_le', v_ea.delegation_payee_le, 'urgent', v_a.urgent, 'pont_fige', v_a.pont_fige),
      jsonb_build_object('date_saisie', coalesce(v_eb.date_saisie, v_ea.date_saisie), 'regle_le', v_eb.regle_le, 'coche_le', v_eb.coche_le, 'coche_par', v_eb.coche_par, 'moyen', coalesce(v_eb.moyen, v_ea.moyen),
                         'delegation', coalesce(v_eb.delegation, false), 'delegation_payee_le', v_eb.delegation_payee_le, 'urgent', v_a.urgent or v_b.urgent, 'pont_fige', true,
                         'ligne_reliee_id', p_ligne_autre));
  else
    -- b. L'autre ligne est découpée : la ligne des Achats est découpée de la même façon (aide interne, qui écrit elle-même la ligne d'historique « relier »),
    -- puis chaque part neuve prend, dans l'ordre des rangs, le paiement de la part correspondante.
    select jsonb_agg(jsonb_build_object('montant', e.montant, 'date', coalesce(e.date_saisie, e.date_lue)::text) order by e.rang) into v_parts
      from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null;
    begin
      v_r := public.tresorerie_decouper_interne(p_ligne_achats, v_parts, 'relier');
    exception when sqlstate 'P0001' then
      -- Les parts de la ligne saisie ne se recopient pas (une part sans montant, par exemple) : une phrase propre à « relier », pas celle du découpage.
      get stacked diagnostics v_detail = pg_exception_detail;
      if v_detail = 'parts_invalides' then
        perform public.tresorerie_refuser('relier_parts_invalides', 'Les parts de la ligne saisie ne peuvent pas être recopiées : corrige-les (un montant pour chaque part), puis relie.');
      end if;
      raise;
    end;
    for v_eb in select e.* from public.tresorerie_echeances e where e.ligne_id = p_ligne_autre and e.remplacee_le is null order by e.rang loop
      v_id := (v_r -> 'parts' -> v_i ->> 'id')::uuid;
      v_i := v_i + 1;
      update public.tresorerie_echeances
         set regle_le = v_eb.regle_le, coche_le = v_eb.coche_le, coche_par = v_eb.coche_par, moyen = v_eb.moyen,
             delegation = v_eb.delegation, delegation_payee_le = v_eb.delegation_payee_le
       where id = v_id;
    end loop;
    v_av := coalesce(v_r -> 'avertissements', '[]'::jsonb);
  end if;

  -- La ligne gardée : urgente si l'une des deux l'était ; figée (une personne a décidé) ; « à confirmer » si les parts ne tombent pas juste.
  update public.tresorerie_lignes
     set urgent = v_a.urgent or v_b.urgent, pont_fige = true,
         a_confirmer = a_confirmer or exists (select 1 from jsonb_array_elements(v_av) x where x ->> 'code' = 'total_different')
   where id = p_ligne_achats;
  -- L'autre ligne : RETIRÉE en direct (même écriture que tresorerie_retirer_ligne, sans l'appeler : elle entrerait et sortirait).
  update public.tresorerie_lignes set archive_le = now(), commentaire_retrait = v_raison, retrait_auto = false, pont_fige = true where id = p_ligne_autre;
  perform public.tresorerie_historiser('relier', p_ligne_autre, null, null, null, null,
    jsonb_build_object('archive', false, 'commentaire_retrait', v_b.commentaire_retrait, 'retrait_auto', v_b.retrait_auto, 'pont_fige', v_b.pont_fige),
    jsonb_build_object('archive', true, 'commentaire_retrait', v_raison, 'retrait_auto', false, 'pont_fige', true, 'reliee_a_id', p_ligne_achats));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_ligne_achats, v_av) || jsonb_build_object('retiree', p_ligne_autre);
end $$;

-- ------------------------------------------------------------------ 5. « Ce sont deux factures »
create or replace function public.tresorerie_pas_doublon(p_ligne_a uuid, p_ligne_b uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_a uuid; v_b uuid; v_id uuid; v_deja boolean := false;
begin
  if p_ligne_a is null or p_ligne_b is null then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if p_ligne_a = p_ligne_b then perform public.tresorerie_refuser('meme_ligne', 'Choisis deux lignes différentes'); end if;
  v_a := least(p_ligne_a, p_ligne_b);
  v_b := greatest(p_ligne_a, p_ligne_b);
  if (select count(*) from public.tresorerie_lignes l where l.id in (v_a, v_b)) <> 2 then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  -- Une paire est toujours une facture reçue par les Achats ET une autre ligne (saisie, reprise ou qui revient), comme celles que la recherche propose.
  if (select count(*) filter (where l.origine = 'achats' and l.facture_id is not null) from public.tresorerie_lignes l where l.id in (v_a, v_b)) <> 1
     or (select count(*) filter (where l.facture_id is null and l.origine <> 'achats') from public.tresorerie_lignes l where l.id in (v_a, v_b)) <> 1 then
    perform public.tresorerie_refuser('paire_invalide', 'Une paire est faite d''une facture reçue par les Achats et d''une autre ligne.');
  end if;
  insert into public.tresorerie_pas_doublons (ligne_a, ligne_b) values (v_a, v_b)
    on conflict on constraint tresorerie_pas_doublons_paire_unique do nothing
    returning id into v_id;
  if v_id is not null then
    perform public.tresorerie_historiser('pas_doublon', v_a, null, null, null, null, null, jsonb_build_object('pas_doublon_avec_id', v_b));
    perform public.tresorerie_historiser('pas_doublon', v_b, null, null, null, null, null, jsonb_build_object('pas_doublon_avec_id', v_a));
  else
    v_deja := true;
    select p.id into v_id from public.tresorerie_pas_doublons p where p.ligne_a = v_a and p.ligne_b = v_b;
  end if;
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_id, '[]'::jsonb) || jsonb_build_object('deja', v_deja);
end $$;

-- ------------------------------------------------------------------ 6. Droits (comme 085 §6, pour les objets de CE fichier seulement : retirer tout, donner à porte seulement)
do $$
declare f text; r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  execute 'revoke all on public.tresorerie_pas_doublons from public';
  foreach r in array array['porte'] || v_roles loop
    if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on public.tresorerie_pas_doublons from %I', r); end if;
  end loop;
  grant select, insert on public.tresorerie_pas_doublons to porte;
  foreach f in array array['public.tresorerie_meme_societe(uuid,uuid)', 'public.tresorerie_relier(uuid,uuid)', 'public.tresorerie_pas_doublon(uuid,uuid)'] loop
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
  ('tresorerie_pas_doublons', 'source', null, null, false,
   'Les paires de lignes de la trésorerie déclarées « Ce sont deux factures » par une personne : elles ne sont plus proposées comme doublons possibles. Ajout seul, écrite par le bouton du module seulement ; ni montant, ni nom.',
   'Une paire de lignes au plus par espace (contrainte unique sur les deux lignes rangées dans l''ordre) ; ajout seul : aucune ligne ne se modifie.')
on conflict (espace_id, nom_table) do update set nature = excluded.nature, verite_ou = excluded.verite_ou, robot = excluded.robot,
  a_valider_par_jerome = excluded.a_valider_par_jerome, explication = excluded.explication, raison_sans_cle_metier = excluded.raison_sans_cle_metier;
select public.poser_liste_tables_journal();
select public.poser_par_ou('tresorerie_pas_doublons');
select public.poser_id_fige('tresorerie_pas_doublons');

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
