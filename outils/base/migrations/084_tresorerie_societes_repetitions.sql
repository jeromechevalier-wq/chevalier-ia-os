-- 084 : Trésorerie, PR 5 : l'écran « Sociétés » (fusion de deux orthographes, lien facultatif vers un fournisseur des Achats) et les DÉPENSES QUI REVIENNENT (modification, création des lignes à
-- l'avance, par l'écran et par la routine). INSTALLÉE dans un espace. SA REPRISE « 7 bis » N'A RIEN FAIT SUR CLOUD SQL (compte d'installation non superutilisateur,
-- sécurité par ligne forcée : aucune ligne vue) : JOUER 102 APRÈS 084, et après chaque rejeu de 084 (102 la rejoue en levant le « forcé » le temps d'un bloc). Installation : avec l'accord du propriétaire, base d'essai d'abord, une sauvegarde avant et une répétition à blanc ; l'espace
-- concerné prévenu. Prérequis : 082 et 083 (module Trésorerie et son pont). APRÈS UN REJEU DE 007, 082 OU 083 : REJOUER 084 (ils redonnent l'ancien corps de tresorerie_garde(), des règles de
-- sécurité par ligne et de tresorerie_modifier_societe()). Tout rejeu complet va jusqu'à la DERNIÈRE migration.
--
-- REJEU DE 082 OU 083 APRÈS 084 : il ne casse pas (la liste fermée des actions de l'historique, reposée par 082/083 sans « generer_ligne », « fusionner_societes » ni « modifier_repetition »,
-- reste seulement « non validée » : poser_contrainte_liste le dit par un avis, voir 009), mais les nouvelles lignes de ces trois actions sont REFUSÉES tant que 084 n'est pas rejouée : rejouer 084.
--
-- Ce que fait ce fichier :
--   1. Une colonne sur tresorerie_repetitions : montant_prochain (le montant que la personne vient de poser sur la fiche de la dépense qui revient : il sert à la PROCHAINE ligne créée,
--      puis s'efface ; ensuite chaque ligne copie le montant de la ligne d'avant, comme la spec le dit).
--   2. La liste des actions de l'historique : trois de plus (fusionner_societes, modifier_repetition, generer_ligne).
--   3. tresorerie_modifier_societe : refaite avec « fournisseur_id » en plus (le lien facultatif vers un fournisseur des Achats ; null = délier).
--   4. tresorerie_fusionner_societes(garder, absorber) : les lignes et les dépenses qui reviennent de l'absorbée passent à la gardée ; l'absorbée est archivée (jamais supprimée) ; la marque
--      Salaires est gardée si l'une des deux l'avait ; chaque ligne déplacée a sa ligne d'historique. Elle AVERTIT (sens ou famille différents), elle ne bloque pas.
--   5. Les dépenses qui reviennent : tresorerie_occurrence_suivante (la date d'après, un 29 à 31 absent valant « dernier jour du mois »), tresorerie_generer_interne (crée les lignes du mois
--      en cours et des 2 suivants, une par échéance, jamais deux fois la même date), tresorerie_generer_maintenant (par l'écran), tresorerie_creer_repetition_depuis_ligne (« + Facture » :
--      la première ligne est déjà là, la répétition en part), tresorerie_modifier_repetition.
--   6. La ROUTINE (voie « robot:routine » de 083) : tresorerie_pont_a_generer (la liste) et tresorerie_pont_generer (le geste). Elle ne touche que ce qu'elle doit : lire les dépenses qui
--      reviennent, faire avancer leur « prochaine date », écrire une ligne « repetition » (montant à confirmer) avec son échéance de rang 1 et sa ligne d'historique. Rien d'autre : le cadenas
--      tresorerie_garde() la borne (erreur « pont_borne »), et les règles de sécurité par ligne ne lui ouvrent que les lignes d'Achats et de répétition.
--
-- Refus (P0001, « detail ») : ceux de 082 et 083, plus fusion_impossible, repetition_arretee, repetition_existe, fournisseur_pris. Prouvée par le test 84_tresorerie_societes.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.tresorerie_entrer_pont()') is null or to_regclass('public.tresorerie_reglages') is null then
    raise exception '084 demande la migration 083 (pont de la trésorerie)';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La colonne
alter table public.tresorerie_repetitions add column if not exists montant_prochain numeric(12,2);
comment on column public.tresorerie_repetitions.montant_prochain is 'Le montant posé par la personne sur la fiche : il sert à la prochaine ligne créée, puis s''efface (les lignes suivantes copient la ligne d''avant).';
alter table public.tresorerie_repetitions drop constraint if exists tresorerie_repetitions_montant_prochain_valide;
alter table public.tresorerie_repetitions add constraint tresorerie_repetitions_montant_prochain_valide check (montant_prochain is null or montant_prochain > 0);

-- ------------------------------------------------------------------ 2. La liste des actions de l'historique
select public.poser_contrainte_liste('tresorerie_historique', 'tresorerie_historique_action_liste',
  'action = any (array[''creer_societe'', ''modifier_societe'', ''creer_ligne'', ''corriger'', ''retirer'', ''remettre'', ''regler'', ''remettre_a_payer'', ''changer_date'', ''decouper'', '
  '''redecouper'', ''urgent'', ''delegation'', ''delegation_payee'', ''solde'', ''repetition'', ''arreter_repetition'', ''defaire'', ''regler_depart'', ''retrait_auto'', ''remise_auto'', ''date_lue'', '
  '''fusionner_societes'', ''modifier_repetition'', ''generer_ligne''])');

-- ------------------------------------------------------------------ 3. Le cadenas et les règles de sécurité par ligne : la routine peut aussi les lignes de répétition
-- Répétitions : lues et avancées (prochaine_le, montant_prochain) par la routine, jamais créées ni autrement modifiées. Sociétés et soldes : l'écran seulement (inchangé).
do $$
begin
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_repetitions;
  create policy tresorerie_acces_ouvert on public.tresorerie_repetitions as restrictive for all to public
    using (public.tresorerie_acces_ouvert()) with check (public.tresorerie_acces_ouvert());
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_lignes;
  create policy tresorerie_acces_ouvert on public.tresorerie_lignes as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and origine in ('achats', 'repetition')));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_echeances;
  create policy tresorerie_acces_ouvert on public.tresorerie_echeances as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))));
  drop policy if exists tresorerie_acces_ouvert on public.tresorerie_historique;
  create policy tresorerie_acces_ouvert on public.tresorerie_historique as restrictive for all to public
    using (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))))
    with check (public.tresorerie_acces_ecran() or (public.tresorerie_acces_pont() and ligne_id is not null
           and exists (select 1 from public.tresorerie_lignes l where l.id = ligne_id and l.origine in ('achats', 'repetition'))));
end $$;

create or replace function public.tresorerie_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'];
  v_robot boolean := current_user::text = any (v_roles)
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (v_roles) and pg_has_role(current_user, r.oid, 'USAGE')));
  v_pont boolean := coalesce(current_setting('app.par_ou', true), '') = 'robot:routine';
  v_socle text[] := array['modifie_le', 'modifie_par', 'archive_le', 'archive_par', 'par_ou'];
  v_ok boolean := false;
begin
  if v_robot or coalesce(current_setting('app.tresorerie_porte', true), '') <> '1' then
    raise exception 'La trésorerie ne s''écrit que par ses boutons' using errcode = 'P0001', detail = 'tresorerie_par_fonction';
  end if;
  if v_pont then
    if tg_table_name = 'tresorerie_lignes' and tg_op = 'INSERT' then
      v_ok := (new.origine = 'achats' and new.facture_id is not null and new.societe_id is null and new.repetition_id is null and new.numero is null and new.date_piece is null
               and new.montant_ttc is null and not new.avoir and not new.urgent and not new.a_confirmer and new.commentaire_retrait is null
               and not new.retrait_auto and not new.pont_fige and new.archive_le is null)
              or (new.origine = 'repetition' and new.facture_id is null and new.societe_id is not null and new.repetition_id is not null and new.numero is null and new.date_piece is null
                  and new.montant_ttc is not null and not new.urgent and new.a_confirmer and new.commentaire_retrait is null
                  and not new.retrait_auto and not new.pont_fige and new.archive_le is null);
    elsif tg_table_name = 'tresorerie_lignes' and tg_op = 'UPDATE' then
      v_ok := (to_jsonb(new) - (v_socle || array['commentaire_retrait', 'retrait_auto'])) = (to_jsonb(old) - (v_socle || array['commentaire_retrait', 'retrait_auto']));
    elsif tg_table_name = 'tresorerie_echeances' and tg_op = 'INSERT' then
      v_ok := (new.rang = 1 and new.montant is null and new.date_saisie is null and new.moyen is null and new.regle_le is null and new.coche_le is null and new.coche_par is null
               and not new.delegation and new.delegation_payee_le is null and new.remplacee_le is null)
              or (new.rang = 1 and new.montant is null and new.date_saisie is not null and new.date_lue is null and new.regle_le is null and new.coche_le is null and new.coche_par is null
                  and not new.delegation and new.delegation_payee_le is null and new.remplacee_le is null);
    elsif tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
      v_ok := (to_jsonb(new) - (v_socle || array['date_lue'])) = (to_jsonb(old) - (v_socle || array['date_lue']));
    elsif tg_table_name = 'tresorerie_repetitions' and tg_op = 'UPDATE' then
      v_ok := (to_jsonb(new) - (v_socle || array['prochaine_le', 'montant_prochain'])) = (to_jsonb(old) - (v_socle || array['prochaine_le', 'montant_prochain']));
    elsif tg_table_name = 'tresorerie_historique' and tg_op = 'INSERT' then
      v_ok := new.action = any (array['creer_ligne', 'retrait_auto', 'remise_auto', 'date_lue', 'generer_ligne']);
    end if;
    if not v_ok then
      raise exception 'La routine du pont ne peut pas écrire cela' using errcode = 'P0001', detail = 'pont_borne';
    end if;
  end if;
  if tg_table_name = 'tresorerie_echeances' and tg_op = 'UPDATE' then
    if old.date_lue is not null and new.date_lue is distinct from old.date_lue then
      raise exception 'La date lue sur la facture ne s''écrase pas : la nouvelle date s''écrit à côté' using errcode = 'P0001', detail = 'date_lue_figee';
    end if;
  end if;
  return new;
end $$;

-- Créer une société : comme 082, avec le refus « fournisseur_pris » (au lieu de societe_existe) quand le fournisseur a déjà sa société.
create or replace function public.tresorerie_creer_societe(p_nom text, p_sens text, p_famille text default 'normal', p_salaires boolean default false, p_fournisseur_id uuid default null)
returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_nom text := btrim(coalesce(p_nom, '')); v_id uuid; v_av jsonb := '[]'::jsonb;
begin
  if v_nom = '' then perform public.tresorerie_refuser('nom_obligatoire', 'Donne un nom à la société'); end if;
  if p_sens is null or p_sens not in ('client', 'fournisseur') then
    perform public.tresorerie_refuser('sens_invalide', 'Dis si c''est un client ou un fournisseur');
  end if;
  if coalesce(p_famille, 'normal') not in ('normal', 'cotisations', 'tva') then perform public.tresorerie_refuser('famille_invalide', 'Famille inconnue'); end if;
  if p_fournisseur_id is not null and not exists (select 1 from public.fournisseurs f where f.id = p_fournisseur_id) then
    perform public.tresorerie_refuser('fournisseur_introuvable', 'Fournisseur introuvable');
  end if;
  if exists (select 1 from public.tresorerie_societes s where s.archive_le is null and lower(btrim(s.nom)) = lower(v_nom)) then
    perform public.tresorerie_refuser('societe_existe', 'Cette société existe déjà');
  end if;
  if p_fournisseur_id is not null and exists (select 1 from public.tresorerie_societes s where s.archive_le is null and s.fournisseur_id = p_fournisseur_id) then
    perform public.tresorerie_refuser('fournisseur_pris', 'Ce fournisseur a déjà sa société');
  end if;
  if exists (select 1 from public.tresorerie_societes s where s.archive_le is null and public.tresorerie_nom_simple(s.nom) = public.tresorerie_nom_simple(v_nom)) then
    v_av := public.tresorerie_avertir(v_av, 'nom_proche', 'Une société au nom très proche existe déjà');
  end if;
  insert into public.tresorerie_societes (nom, sens, famille, salaires, fournisseur_id)
  values (v_nom, p_sens, coalesce(p_famille, 'normal'), coalesce(p_salaires, false), p_fournisseur_id) returning id into v_id;
  perform public.tresorerie_historiser('creer_societe', null, null, v_id, null, null, null,
    jsonb_build_object('nom', v_nom, 'sens', p_sens, 'famille', coalesce(p_famille, 'normal'), 'salaires', coalesce(p_salaires, false), 'fournisseur_id', p_fournisseur_id));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_id, v_av);
end $$;

-- ------------------------------------------------------------------ 4. Société : le lien facultatif vers un fournisseur des Achats (champs permis : nom, sens, famille, salaires, fournisseur_id)
create or replace function public.tresorerie_modifier_societe(p_id uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_s public.tresorerie_societes%rowtype; v_inconnu text; v_nom text; v_sens text; v_famille text; v_sal boolean; v_four uuid; v_av jsonb := '[]'::jsonb;
begin
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then perform public.tresorerie_refuser('champ_inconnu', 'Rien à modifier'); end if;
  select k into v_inconnu from jsonb_object_keys(p_champs) k where k <> all (array['nom', 'sens', 'famille', 'salaires', 'fournisseur_id']) order by k limit 1;
  if v_inconnu is not null then perform public.tresorerie_refuser('champ_inconnu', 'Ce champ ne se modifie pas ici : ' || v_inconnu); end if;
  select * into v_s from public.tresorerie_societes where id = p_id for update;
  if not found or v_s.archive_le is not null then perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable'); end if;
  v_nom := case when p_champs ? 'nom' then btrim(coalesce(p_champs ->> 'nom', '')) else v_s.nom end;
  v_sens := case when p_champs ? 'sens' then p_champs ->> 'sens' else v_s.sens end;
  v_famille := case when p_champs ? 'famille' then p_champs ->> 'famille' else v_s.famille end;
  v_sal := case when p_champs ? 'salaires' then (p_champs ->> 'salaires')::boolean else v_s.salaires end;
  v_four := case when p_champs ? 'fournisseur_id' then nullif(p_champs ->> 'fournisseur_id', '')::uuid else v_s.fournisseur_id end;
  if v_nom = '' then perform public.tresorerie_refuser('nom_obligatoire', 'Donne un nom à la société'); end if;
  if v_sens not in ('client', 'fournisseur') then perform public.tresorerie_refuser('sens_invalide', 'Dis si c''est un client ou un fournisseur'); end if;
  if v_famille not in ('normal', 'cotisations', 'tva') then perform public.tresorerie_refuser('famille_invalide', 'Famille inconnue'); end if;
  if exists (select 1 from public.tresorerie_societes s where s.id <> p_id and s.archive_le is null and lower(btrim(s.nom)) = lower(v_nom)) then
    perform public.tresorerie_refuser('societe_existe', 'Cette société existe déjà');
  end if;
  if v_four is not null and v_four is distinct from v_s.fournisseur_id then
    if not exists (select 1 from public.fournisseurs f where f.id = v_four) then perform public.tresorerie_refuser('fournisseur_introuvable', 'Fournisseur introuvable'); end if;
    if exists (select 1 from public.tresorerie_societes s where s.id <> p_id and s.archive_le is null and s.fournisseur_id = v_four) then
      perform public.tresorerie_refuser('fournisseur_pris', 'Ce fournisseur a déjà sa société');
    end if;
  end if;
  if v_nom is distinct from v_s.nom and exists (select 1 from public.tresorerie_societes s where s.id <> p_id and s.archive_le is null
                                               and public.tresorerie_nom_simple(s.nom) = public.tresorerie_nom_simple(v_nom)) then
    v_av := public.tresorerie_avertir(v_av, 'nom_proche', 'Une société au nom très proche existe déjà');
  end if;
  update public.tresorerie_societes set nom = v_nom, sens = v_sens, famille = v_famille, salaires = v_sal, fournisseur_id = v_four where id = p_id;
  perform public.tresorerie_historiser('modifier_societe', null, null, p_id, null, null,
    jsonb_build_object('nom', v_s.nom, 'sens', v_s.sens, 'famille', v_s.famille, 'salaires', v_s.salaires, 'fournisseur_id', v_s.fournisseur_id),
    jsonb_build_object('nom', v_nom, 'sens', v_sens, 'famille', v_famille, 'salaires', v_sal, 'fournisseur_id', v_four));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_id, v_av);
end $$;

-- ------------------------------------------------------------------ 5. Réunir deux sociétés (deux orthographes de la même)
-- La société GARDÉE reçoit tout ; l'ABSORBÉE est archivée (son nom se libère, elle reste dans l'historique). Les deux sont verrouillées dans l'ordre de leurs identifiants (deux fusions croisées
-- ne s'attendent pas l'une l'autre). Rien n'est supprimé : les lignes retirées passent aussi à la gardée.
create or replace function public.tresorerie_fusionner_societes(p_garder uuid, p_absorber uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_g public.tresorerie_societes%rowtype; v_a public.tresorerie_societes%rowtype; v_av jsonb := '[]'::jsonb;
        v_lignes uuid[]; v_reps uuid[]; v_l uuid; v_sal boolean; v_four uuid;
begin
  if p_garder is null or p_absorber is null or p_garder = p_absorber then perform public.tresorerie_refuser('fusion_impossible', 'Choisis deux sociétés différentes'); end if;
  perform 1 from public.tresorerie_societes where id in (p_garder, p_absorber) order by id for update;
  select * into v_g from public.tresorerie_societes where id = p_garder and archive_le is null;
  if not found then perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable'); end if;
  select * into v_a from public.tresorerie_societes where id = p_absorber and archive_le is null;
  if not found then perform public.tresorerie_refuser('societe_introuvable', 'Société introuvable'); end if;
  if v_g.sens <> v_a.sens then v_av := public.tresorerie_avertir(v_av, 'sens_different', 'L''une est un client et l''autre un fournisseur : la société gardée garde son sens'); end if;
  if v_g.famille <> v_a.famille then v_av := public.tresorerie_avertir(v_av, 'famille_differente', 'Les deux familles étaient différentes : la société gardée garde la sienne'); end if;
  if v_g.fournisseur_id is not null and v_a.fournisseur_id is not null then v_av := public.tresorerie_avertir(v_av, 'fournisseur_delie', 'Les deux sociétés étaient reliées à un fournisseur : celui de l''autre société est délié'); end if;
  v_sal := v_g.salaires or v_a.salaires;
  if v_sal and not v_g.salaires then v_av := public.tresorerie_avertir(v_av, 'salaires_ajoute', 'La marque Salaires de l''autre société est gardée'); end if;
  v_four := coalesce(v_g.fournisseur_id, v_a.fournisseur_id);
  select coalesce(array_agg(l.id order by l.id), array[]::uuid[]) into v_lignes from public.tresorerie_lignes l where l.societe_id = p_absorber;
  select coalesce(array_agg(r.id order by r.id), array[]::uuid[]) into v_reps from public.tresorerie_repetitions r where r.societe_id = p_absorber;
  -- Le lien fournisseur de l'absorbée se libère d'abord (un fournisseur n'a qu'une société), puis passe à la gardée si elle n'en avait pas.
  update public.tresorerie_societes set fournisseur_id = null where id = p_absorber and fournisseur_id is not null;
  update public.tresorerie_lignes set societe_id = p_garder where societe_id = p_absorber;
  update public.tresorerie_repetitions set societe_id = p_garder where societe_id = p_absorber;
  update public.tresorerie_societes set salaires = v_sal, fournisseur_id = v_four where id = p_garder;
  update public.tresorerie_societes set archive_le = clock_timestamp() where id = p_absorber;
  foreach v_l in array v_lignes loop
    perform public.tresorerie_historiser('fusionner_societes', v_l, null, p_garder, null, null,
      jsonb_build_object('societe_id', p_absorber, 'societe', v_a.nom), jsonb_build_object('societe_id', p_garder, 'societe', v_g.nom));
  end loop;
  perform public.tresorerie_historiser('fusionner_societes', null, null, p_garder, null, null,
    jsonb_build_object('gardee', jsonb_build_object('nom', v_g.nom, 'sens', v_g.sens, 'famille', v_g.famille, 'salaires', v_g.salaires, 'fournisseur_id', v_g.fournisseur_id),
                       'absorbee', jsonb_build_object('id', p_absorber, 'nom', v_a.nom, 'sens', v_a.sens, 'famille', v_a.famille, 'salaires', v_a.salaires, 'fournisseur_id', v_a.fournisseur_id)),
    jsonb_build_object('lignes', coalesce(array_length(v_lignes, 1), 0), 'repetitions', coalesce(array_length(v_reps, 1), 0), 'salaires', v_sal, 'fournisseur_id', v_four));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_garder, v_av) || jsonb_build_object('lignes', coalesce(array_length(v_lignes, 1), 0), 'repetitions', coalesce(array_length(v_reps, 1), 0));
end $$;

-- ------------------------------------------------------------------ 6. Les dépenses qui reviennent
-- La date d'après : le mois (1), le trimestre (3) ou l'année (12) qui suit, au bon quantième ; un 29, 30 ou 31 qui n'existe pas vaut le dernier jour du mois.
create or replace function public.tresorerie_occurrence_suivante(p_date date, p_periodicite text, p_jour integer) returns date
language sql immutable
set search_path = public, pg_temp as $$
  select least((x.m)::date + (p_jour - 1), ((x.m) + interval '1 month - 1 day')::date)
    from (select date_trunc('month', p_date::timestamp) + make_interval(months => case p_periodicite when 'mois' then 1 when 'trimestre' then 3 else 12 end) as m) x $$;

-- Note : la ligne saisie à la main par « + Facture » (origine « saisie ») est rattachée à la dépense : elle compte pour « le montant de la ligne d'avant » comme les lignes d'origine
-- « repetition », par la DATE de son échéance de rang 1 (jamais par l'ordre de création : plusieurs lignes naissent dans la même transaction, donc au même instant).
-- Crée les lignes d'une dépense qui revient jusqu'à la fin du 2e mois suivant (mois en cours + 2). AUCUNE marque ni entrée ici : l'écran (generer_maintenant) et la routine (pont_generer)
-- entrent chacun par leur porte, puis l'appellent. Chaque ligne copie le montant de la ligne d'avant (ou, à défaut, celui de la fiche), est « à confirmer », et n'est jamais créée deux fois
-- pour la même date (même si la personne a retiré la première : un retrait ne ressuscite pas). 24 lignes au plus par appel ; la suite au passage suivant.
create or replace function public.tresorerie_generer_interne(p_repetition uuid, p_limite integer default 24) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_r public.tresorerie_repetitions%rowtype; v_horizon date; v_n integer := 0; v_l uuid; v_e uuid; v_montant numeric; v_jour date; v_prochaine date; v_reste numeric;
begin
  select * into v_r from public.tresorerie_repetitions where id = p_repetition for update;
  if not found or v_r.arretee_le is not null or v_r.prochaine_le is null then return 0; end if;
  v_horizon := (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '3 month - 1 day')::date;
  v_prochaine := v_r.prochaine_le;
  v_reste := v_r.montant_prochain;
  while v_prochaine <= v_horizon and v_n < least(greatest(coalesce(p_limite, 24), 1), 60) loop
    v_jour := v_prochaine;
    if not exists (select 1 from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id where l.repetition_id = v_r.id and e.date_saisie = v_jour) then
      v_montant := coalesce(v_reste,
        (select l.montant_ttc from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id and e.rang = 1 and e.remplacee_le is null
          where l.repetition_id = v_r.id and l.archive_le is null and l.montant_ttc is not null order by e.date_saisie desc nulls last, l.id desc limit 1),
        v_r.montant);
      insert into public.tresorerie_lignes (societe_id, montant_ttc, avoir, a_confirmer, origine, repetition_id)
      values (v_r.societe_id, round(v_montant, 2), v_r.avoir, true, 'repetition', v_r.id) returning id into v_l;
      insert into public.tresorerie_echeances (ligne_id, rang, date_saisie, moyen) values (v_l, 1, v_jour, v_r.moyen) returning id into v_e;
      perform public.tresorerie_historiser('generer_ligne', v_l, v_e, v_r.societe_id, null, v_r.id, null,
        jsonb_build_object('date_echeance', v_jour, 'montant_ttc', round(v_montant, 2), 'avoir', v_r.avoir, 'moyen', v_r.moyen, 'periodicite', v_r.periodicite));
      v_n := v_n + 1;
    end if;
    v_reste := null;
    v_prochaine := public.tresorerie_occurrence_suivante(v_jour, v_r.periodicite, v_r.jour);
  end loop;
  if v_prochaine is distinct from v_r.prochaine_le or v_r.montant_prochain is not null then
    update public.tresorerie_repetitions set prochaine_le = v_prochaine, montant_prochain = v_reste where id = v_r.id;
  end if;
  return v_n;
end $$;

-- Par l'écran : « crée maintenant les lignes qui manquent » (après une création ou une modification). Une dépense arrêtée ne crée rien.
create or replace function public.tresorerie_generer_maintenant(p_repetition uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_n integer;
begin
  if not exists (select 1 from public.tresorerie_repetitions r where r.id = p_repetition) then perform public.tresorerie_refuser('repetition_introuvable', 'Dépense qui revient introuvable'); end if;
  v_n := public.tresorerie_generer_interne(p_repetition);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_repetition, '[]'::jsonb) || jsonb_build_object('creees', v_n);
end $$;

-- « + Facture » avec « Cette dépense revient ? » : la ligne est DÉJÀ saisie ; la dépense qui revient en part (jour = celui de son échéance, montant, moyen et avoir recopiés de la ligne),
-- la ligne y est rattachée, et la première occurrence est la première date d'après qui n'est pas passée (jamais de retard fabriqué à la création). Les lignes à venir se créent aussitôt.
create or replace function public.tresorerie_creer_repetition_depuis_ligne(p_ligne_id uuid, p_periodicite text) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_l public.tresorerie_lignes%rowtype; v_e public.tresorerie_echeances%rowtype; v_date date; v_jour integer; v_prochaine date; v_id uuid; v_n integer; v_garde integer := 0;
begin
  if p_periodicite is null or p_periodicite not in ('mois', 'trimestre', 'annee') then perform public.tresorerie_refuser('periodicite_invalide', 'Périodicité inconnue'); end if;
  select * into v_l from public.tresorerie_lignes where id = p_ligne_id for update;
  if not found then perform public.tresorerie_refuser('ligne_introuvable', 'Ligne introuvable'); end if;
  if v_l.archive_le is not null then perform public.tresorerie_refuser('ligne_retiree', 'Cette ligne est retirée'); end if;
  if v_l.repetition_id is not null then perform public.tresorerie_refuser('repetition_existe', 'Cette ligne fait déjà partie d''une dépense qui revient'); end if;
  if v_l.origine <> 'saisie' then perform public.tresorerie_refuser('champ_achats', 'Seule une ligne saisie à la main peut devenir une dépense qui revient'); end if;
  if v_l.societe_id is null or v_l.facture_id is not null or v_l.montant_ttc is null or v_l.montant_ttc <= 0 then perform public.tresorerie_refuser('champ_achats', 'Cette ligne ne peut pas revenir toute seule'); end if;
  select * into v_e from public.tresorerie_echeances where ligne_id = p_ligne_id and remplacee_le is null order by rang limit 1;
  v_date := coalesce(v_e.date_saisie, v_e.date_lue);
  if v_date is null then perform public.tresorerie_refuser('date_obligatoire', 'Donne la date d''échéance'); end if;
  v_jour := extract(day from v_date)::integer;
  v_prochaine := public.tresorerie_occurrence_suivante(v_date, p_periodicite, v_jour);
  while v_prochaine < public.tresorerie_aujourdhui() and v_garde < 400 loop
    v_prochaine := public.tresorerie_occurrence_suivante(v_prochaine, p_periodicite, v_jour);
    v_garde := v_garde + 1;
  end loop;
  insert into public.tresorerie_repetitions (societe_id, periodicite, jour, montant, moyen, avoir, prochaine_le)
  values (v_l.societe_id, p_periodicite, v_jour, v_l.montant_ttc, v_e.moyen, v_l.avoir, v_prochaine) returning id into v_id;
  update public.tresorerie_lignes set repetition_id = v_id where id = p_ligne_id;
  perform public.tresorerie_historiser('repetition', p_ligne_id, null, v_l.societe_id, null, v_id, null,
    jsonb_build_object('periodicite', p_periodicite, 'jour', v_jour, 'montant', v_l.montant_ttc, 'moyen', v_e.moyen, 'avoir', v_l.avoir, 'prochaine_le', v_prochaine, 'depuis_ligne', true));
  v_n := public.tresorerie_generer_interne(v_id);
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(v_id, '[]'::jsonb) || jsonb_build_object('creees', v_n);
end $$;

-- Modifier une dépense qui revient (champs : montant, jour, moyen, periodicite, avoir). Les lignes DÉJÀ créées ne bougent pas (chacune se modifie à part) ; le nouveau montant sert à la
-- prochaine ligne créée. Un nouveau jour ou une nouvelle périodicité refait la prochaine date (dans le même mois, ou le suivant si elle est passée).
create or replace function public.tresorerie_modifier_repetition(p_id uuid, p_champs jsonb) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer(); v_r public.tresorerie_repetitions%rowtype; v_inconnu text; v_montant numeric; v_jour integer; v_moyen text; v_per text; v_avoir boolean;
        v_prochaine date; v_prochain_montant numeric; v_garde integer := 0; v_derniere date;
begin
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' or p_champs = '{}'::jsonb then perform public.tresorerie_refuser('champ_inconnu', 'Rien à modifier'); end if;
  select k into v_inconnu from jsonb_object_keys(p_champs) k where k <> all (array['montant', 'jour', 'moyen', 'periodicite', 'avoir']) order by k limit 1;
  if v_inconnu is not null then perform public.tresorerie_refuser('champ_inconnu', 'Ce champ ne se modifie pas ici : ' || v_inconnu); end if;
  select * into v_r from public.tresorerie_repetitions where id = p_id for update;
  if not found then perform public.tresorerie_refuser('repetition_introuvable', 'Dépense qui revient introuvable'); end if;
  if v_r.arretee_le is not null then perform public.tresorerie_refuser('repetition_arretee', 'Cette dépense ne revient plus'); end if;
  v_montant := case when p_champs ? 'montant' then (p_champs ->> 'montant')::numeric else v_r.montant end;
  v_jour := case when p_champs ? 'jour' then (p_champs ->> 'jour')::integer else v_r.jour end;
  v_moyen := case when p_champs ? 'moyen' then nullif(p_champs ->> 'moyen', '') else v_r.moyen end;
  v_per := case when p_champs ? 'periodicite' then p_champs ->> 'periodicite' else v_r.periodicite end;
  v_avoir := case when p_champs ? 'avoir' then (p_champs ->> 'avoir')::boolean else v_r.avoir end;
  if v_montant is null or v_montant <= 0 or v_montant >= 10000000000 then perform public.tresorerie_refuser('montant_invalide', 'Le montant doit être un nombre positif'); end if;
  if v_jour is null or v_jour < 1 or v_jour > 31 then perform public.tresorerie_refuser('jour_invalide', 'Le jour va de 1 à 31'); end if;
  if v_per is null or v_per not in ('mois', 'trimestre', 'annee') then perform public.tresorerie_refuser('periodicite_invalide', 'Périodicité inconnue'); end if;
  if v_moyen is not null and v_moyen not in ('virement', 'prelevement', 'cb', 'cheque', 'traite') then perform public.tresorerie_refuser('moyen_invalide', 'Moyen de paiement inconnu'); end if;
  v_prochaine := v_r.prochaine_le;
  if v_per <> v_r.periodicite then
    -- Un autre rythme : on repart de la DERNIÈRE échéance créée pour cette dépense (retirées comprises : un retrait ne ressuscite pas une date), puis on avance jusqu'à une date non passée.
    select max(e.date_saisie) into v_derniere from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id and e.rang = 1 and e.remplacee_le is null where l.repetition_id = p_id;
    if v_derniere is not null then
      v_prochaine := public.tresorerie_occurrence_suivante(v_derniere, v_per, v_jour);
      while v_prochaine < public.tresorerie_aujourdhui() and v_garde < 400 loop
        v_prochaine := public.tresorerie_occurrence_suivante(v_prochaine, v_per, v_jour);
        v_garde := v_garde + 1;
      end loop;
    end if;
  elsif v_jour <> v_r.jour and v_r.prochaine_le is not null then
    v_prochaine := least(date_trunc('month', v_r.prochaine_le::timestamp)::date + (v_jour - 1), (date_trunc('month', v_r.prochaine_le::timestamp) + interval '1 month - 1 day')::date);
    while v_prochaine < public.tresorerie_aujourdhui() and v_garde < 400 loop
      v_prochaine := public.tresorerie_occurrence_suivante(v_prochaine, v_per, v_jour);
      v_garde := v_garde + 1;
    end loop;
  end if;
  v_prochain_montant := case when p_champs ? 'montant' and round(v_montant, 2) is distinct from v_r.montant then round(v_montant, 2) else v_r.montant_prochain end;
  update public.tresorerie_repetitions set montant = round(v_montant, 2), jour = v_jour, moyen = v_moyen, periodicite = v_per, avoir = v_avoir, prochaine_le = v_prochaine, montant_prochain = v_prochain_montant
   where id = p_id;
  perform public.tresorerie_historiser('modifier_repetition', null, null, v_r.societe_id, null, p_id,
    jsonb_build_object('periodicite', v_r.periodicite, 'jour', v_r.jour, 'montant', v_r.montant, 'moyen', v_r.moyen, 'avoir', v_r.avoir, 'prochaine_le', v_r.prochaine_le),
    jsonb_build_object('periodicite', v_per, 'jour', v_jour, 'montant', round(v_montant, 2), 'moyen', v_moyen, 'avoir', v_avoir, 'prochaine_le', v_prochaine));
  perform public.tresorerie_sortir();
  return public.tresorerie_resultat(p_id, '[]'::jsonb);
end $$;

-- ------------------------------------------------------------------ 7. La routine : la liste et le geste
create or replace function public.tresorerie_pont_a_generer(p_apres_le timestamptz default null, p_apres_id uuid default null, p_limite integer default 50)
returns table (cible_id uuid, arrivee text)
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_horizon date := (date_trunc('month', public.tresorerie_aujourdhui()::timestamp) + interval '3 month - 1 day')::date;
begin
  return query
    select r.id, to_char(r.cree_le at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
      from public.tresorerie_repetitions r
     where r.arretee_le is null and r.archive_le is null and r.prochaine_le is not null and r.prochaine_le <= v_horizon
       and (p_apres_le is null or (r.cree_le, r.id) > (p_apres_le, coalesce(p_apres_id, '00000000-0000-0000-0000-000000000000'::uuid)))
     order by r.cree_le, r.id
     limit least(greatest(coalesce(p_limite, 50), 1), 500);
  perform public.tresorerie_sortir();
end $$;

create or replace function public.tresorerie_pont_generer(p_repetition uuid) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_qui text := public.tresorerie_entrer_pont(); v_n integer;
begin
  v_n := public.tresorerie_generer_interne(p_repetition);
  perform public.tresorerie_sortir();
  return jsonb_build_object('ok', true, 'fait', v_n > 0, 'creees', v_n);
end $$;

-- ------------------------------------------------------------------ 7 bis. Reprise des dépenses créées par la PR 4 (tresorerie_creer_repetition de 082, sans lignes rattachées)
-- Rejouable : ne touche que les dépenses NON arrêtées SANS aucune ligne rattachée. Pour chacune, la ligne saisie de même société, même montant et même jour du mois (la plus récente) lui est
-- rattachée, et la prochaine date repart de cette ligne (jamais dans le passé). Une dépense sans ligne correspondante reste telle quelle (la routine crée ses lignes). Aucun historique écrit.
do $$
declare v_r record; v_l uuid; v_d date; v_p date; v_garde integer;
begin
  perform set_config('app.tresorerie_porte', '1', true);
  for v_r in select r.* from public.tresorerie_repetitions r
              where r.arretee_le is null and r.archive_le is null and not exists (select 1 from public.tresorerie_lignes l where l.repetition_id = r.id) order by r.id loop
    select l.id, e.date_saisie into v_l, v_d
      from public.tresorerie_lignes l join public.tresorerie_echeances e on e.ligne_id = l.id and e.rang = 1 and e.remplacee_le is null
     where l.societe_id = v_r.societe_id and l.origine = 'saisie' and l.repetition_id is null and l.archive_le is null and l.montant_ttc = v_r.montant
       and e.date_saisie is not null and extract(day from e.date_saisie)::integer = v_r.jour
     order by e.date_saisie desc, l.id desc limit 1;
    if v_l is not null then
      update public.tresorerie_lignes set repetition_id = v_r.id where id = v_l;
      v_p := public.tresorerie_occurrence_suivante(v_d, v_r.periodicite, v_r.jour);
      v_garde := 0;
      while v_p < public.tresorerie_aujourdhui() and v_garde < 400 loop
        v_p := public.tresorerie_occurrence_suivante(v_p, v_r.periodicite, v_r.jour);
        v_garde := v_garde + 1;
      end loop;
      update public.tresorerie_repetitions set prochaine_le = v_p where id = v_r.id;
    end if;
    v_l := null;
  end loop;
  perform set_config('app.tresorerie_porte', '', true);
end $$;

-- ------------------------------------------------------------------ 8. Droits (comme 083 §11 : retirer tout, donner à porte seulement)
do $$
declare f text; r text; v_roles text[] := array['robot_reflets', 'indicateurs', 'robot_courrier', 'robot_lecture'];
begin
  for f in select p.oid::regprocedure::text from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'tresorerie\_%' loop
    execute format('revoke all on function %s from public', f);
    foreach r in array v_roles || array['porte'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function %s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function %s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 9. Registre et mode d'emploi (la colonne neuve passe à « non » comme toutes celles du module)
select public.structure_debut();
-- (Le texte du registre de tresorerie_repetitions, écrit par 082, n'est pas réécrit ici : la copie de chaque espace doit rester celle du modèle.)
select public.poser_liste_tables_journal();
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
