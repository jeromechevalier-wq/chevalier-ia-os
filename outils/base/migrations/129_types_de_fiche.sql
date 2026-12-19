-- 129 : LES CINQ TYPES DE FICHE (D2c, 19/12/2026 ; décisions 71 à 88 de la spec « fusion fournisseurs / clients »). Une fiche du répertoire (crmsql_, migration 120) porte UN SEUL type, obligatoire à la
-- création : Client particulier, Client entreprise, Fournisseur, Salarié, Organisme. Le type est une étiquette PROTÉGÉE (code rempli) ; le mot « type » est celui de l'écran, « étiquette » reste le
-- nom technique dans la base. Le genre de la fiche (personne ou organisation) est INVISIBLE et se déduit du type : Client particulier et Salarié = personne ; Client entreprise, Fournisseur et Organisme
-- = organisation. Deux tables de fiches gardées. AUCUNE colonne, AUCUNE table ajoutée.
-- Prérequis : 120 (répertoire) et 122 (modèle neuf de la trésorerie : la vue des échéances lit les types) ; la migration refuse de se jouer sans eux (« jouer d'abord 120 et 122 »).
--
-- Ce que fait ce fichier, dans cet ordre :
--   1. Contrôles AVANT tout changement, par espace, en comptes seulement : un lien (actif ou non) vers une des cinq anciennes étiquettes, une fiche à plusieurs liens actifs, un lien actif dont le type
--      ne va pas avec le genre de la fiche, un lien actif vers une étiquette sans code, une étiquette libre dont le nom est celui d'un type. Un compte non nul = ARRÊT sans rien changer, avec un
--      message qui ne donne que le nombre et l'espace. Rien n'est reclassé tout seul.
--   2. Retrait des CINQ anciennes étiquettes de départ (client, prospect, tiers, cotisations, tva), sans lien nulle part (contrôle 1). Le socle refuse tout « delete » (001, aa_socle_pas_de_suppression,
--      même au propriétaire) : EXCEPTION ÉCRITE à la règle, le temps de ce seul retrait (précédent : scripts/050-revenir.sql) : le déclencheur est coupé puis REMIS, et un contrôle de fin
--      refuse de valider s'il n'est pas remis. Aucune fiche, aucun lien, aucun mouvement n'est touché ; « salarie » n'est ni modifiée ni retirée.
--   3. Liste fermée des codes de crmsql_etiquettes : les cinq codes de type (le retrait vient AVANT la liste).
--   4. Deux index partiels uniques : une seule étiquette ACTIVE par fiche (même par du SQL direct).
--   5. Fonctions réécrites EN ENTIER (corps lu dans la 120, seules les lignes dites changent) : crmsql_assurer_etiquettes_interne (les cinq types), crmsql_poser_etiquettes_protegees
--      (seuil : les cinq CODES de type, pas « six codes quelconques »), crmsql_etiquettes_valides (exactement UN type, avec un code : type_obligatoire, type_unique), crmsql_doublon_nom (cherche le même nom
--      dans les DEUX tables). Les trois fonctions de création et de changement d'étiquettes ne sont PAS redéfinies : elles passent par crmsql_etiquettes_valides.
--   6. La base reste la dernière barrière : un déclencheur (crmsql_type_selon_genre, ac_crmsql_type_genre) refuse un type qui ne va pas avec le genre de la fiche (type_incoherent), après le cadenas.
--   7. Le semis des cinq types dans CHAQUE espace connu, un espace à la fois (la sécurité par ligne forcée vaut aussi pour le propriétaire).
--   8. La vue tresorerie_v_echeances (mêmes colonnes, mêmes droits) : la « famille » d'un mouvement du NOUVEAU modèle vaut toujours « normal » (la classification cotisations / tva déduite des étiquettes
--      de la fiche disparaît du nouveau modèle) ; « salaires » se lit sur le type « salarie ». La branche du vieux modèle (société) est IDENTIQUE.
--   9. Droits (identiques avant / après), explication du registre, contrôles de fin.
--
-- Refus ajoutés (errcode P0001, code dans « detail ») : type_obligatoire, type_unique, type_incoherent. doublon_nom garde son « hint » (l'identifiant seul, jamais un nom).
-- REJEU : rejouable. Tout rejeu va jusqu'à la DERNIÈRE migration : après un rejeu de 007, 082, 085, 099, 120 ou 122, aller jusqu'à la 129 (JAMAIS 120 ni 122 seules : 120 remet la liste à six codes
-- et les anciennes étiquettes). Ordre de retour arrière : 129-revenir, puis 122-revenir, puis 120-revenir.
-- Retour arrière : scripts/129-revenir.sql. Prouvée par tests/129_types_de_fiche.sql et par les tester-*.mjs (crmsql, tresorerie-ecriture, tresorerie-prevision, tresorerie-rejeu).

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

-- ------------------------------------------------------------------ 0. Prérequis
do $$ begin
  if to_regclass('public.crmsql_etiquettes') is null or to_regclass('public.crmsql_personnes_etiquettes') is null or to_regclass('public.crmsql_organisations_etiquettes') is null
     or to_regclass('public.tresorerie_v_echeances') is null or to_regprocedure('public.crmsql_etiquettes_valides(uuid[])') is null then
    raise exception '129 : jouer d''abord 120 et 122 (répertoire des fiches et modèle neuf de la trésorerie)';
  end if;
  if to_regprocedure('public.espaces_connus()') is null or to_regprocedure('public.preparer_espaces()') is null or to_regprocedure('public.tresorerie_reprise_nom(text)') is null then
    raise exception '129 demande 050 et 087';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. Contrôles avant tout changement (comptes seulement : ni nom ni identifiant de fiche dans les messages)
do $$
declare
  v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), ''); v_n integer;
  v_anciens text[] := array['client', 'prospect', 'tiers', 'cotisations', 'tva'];
  v_noms text[] := array['Client particulier', 'Client entreprise', 'Fournisseur', 'Salarié', 'Organisme'];
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    -- (a) un lien, actif ou non, vers une ancienne étiquette de départ
    select count(*)::int into v_n from (
      select l.id from public.crmsql_personnes_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id where l.espace_id = v_e and e.code = any (v_anciens)
      union all
      select l.id from public.crmsql_organisations_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id where l.espace_id = v_e and e.code = any (v_anciens)) x;
    if v_n > 0 then
      raise exception '129 : % fiche(s) portent encore une ancienne étiquette (espace %) : à reclasser avec l''accord du propriétaire du produit avant cette migration', v_n, v_e using errcode = 'P0001', detail = 'ancienne_etiquette_utilisee';
    end if;
    -- (b) une fiche à plus d'un lien actif
    select count(*)::int into v_n from (
      select l.personne_id from public.crmsql_personnes_etiquettes l where l.espace_id = v_e and l.actif group by l.personne_id having count(*) > 1
      union all
      select l.organisation_id from public.crmsql_organisations_etiquettes l where l.espace_id = v_e and l.actif group by l.organisation_id having count(*) > 1) x;
    if v_n > 0 then
      raise exception '129 : % fiche(s) ont plus d''un type actif (espace %) : à corriger avec l''accord du propriétaire du produit avant cette migration', v_n, v_e using errcode = 'P0001', detail = 'plusieurs_types_actifs';
    end if;
    -- (c) un lien actif dont le type ne va pas avec le genre de la fiche ; (d) un lien actif vers une étiquette sans code
    select count(*)::int into v_n from (
      select l.id from public.crmsql_personnes_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id
       where l.espace_id = v_e and l.actif and (e.code is null or e.code <> all (array['client_particulier', 'salarie']))
      union all
      select l.id from public.crmsql_organisations_etiquettes l join public.crmsql_etiquettes e on e.espace_id = l.espace_id and e.id = l.etiquette_id
       where l.espace_id = v_e and l.actif and (e.code is null or e.code <> all (array['client_entreprise', 'fournisseur', 'organisme']))) x;
    if v_n > 0 then
      raise exception '129 : % lien(s) actif(s) vont avec une étiquette qui n''est pas un type de ce genre de fiche (espace %) : à corriger avec l''accord du propriétaire du produit avant cette migration', v_n, v_e
        using errcode = 'P0001', detail = 'type_incoherent_existant';
    end if;
    -- (e) une étiquette libre dont le nom simplifié est celui d'un type : le semis s'arrêterait sur « nom_deja_pris »
    select count(*)::int into v_n from public.crmsql_etiquettes e
     where e.espace_id = v_e and e.archive_le is null and e.code is null and public.tresorerie_reprise_nom(e.nom) = any (select public.tresorerie_reprise_nom(x) from unnest(v_noms) x);
    if v_n > 0 then
      raise exception '129 : % étiquette(s) libre(s) portent le nom d''un type de fiche (espace %) : à renommer avec l''accord du propriétaire du produit avant cette migration', v_n, v_e using errcode = 'P0001', detail = 'nom_de_type_pris';
    end if;
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

-- ------------------------------------------------------------------ 2. Retrait des cinq anciennes étiquettes (exception écrite à « jamais de suppression » : lignes de semis sans lien, contrôle 1)
-- Désactivation, suppression et réactivation du déclencheur dans UN SEUL bloc (modèle de 050-revenir) : si le delete échoue, rien ne reste coupé.
do $$
declare v_e text; v_n integer; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  execute 'alter table public.crmsql_etiquettes disable trigger aa_socle_pas_de_suppression';
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.crmsql_porte', '1', true);
    execute 'delete from public.crmsql_etiquettes where espace_id = $1 and code = any (array[''client'', ''prospect'', ''tiers'', ''cotisations'', ''tva''])' using v_e;
    get diagnostics v_n = row_count;
    perform set_config('app.crmsql_porte', '', true);
    raise notice '129, espace % : % ancienne(s) étiquette(s) retirée(s)', v_e, v_n;
    if v_n > 5 then
      raise exception '129 : % lignes retirées dans l''espace % (cinq au plus attendues) : on arrête tout', v_n, v_e using errcode = 'P0001', detail = 'retrait_trop_large';
    end if;
  end loop;
  execute 'alter table public.crmsql_etiquettes enable trigger aa_socle_pas_de_suppression';
  perform set_config('app.espace_id', v_avant, true);
end $$;

-- ------------------------------------------------------------------ 3. La liste fermée des codes : les cinq types (le retrait des anciennes lignes vient AVANT)
select public.poser_contrainte_liste('crmsql_etiquettes', 'crmsql_etiquettes_code_liste',
  'code is null or code = any (array[''client_particulier'', ''client_entreprise'', ''fournisseur'', ''salarie'', ''organisme''])');

-- ------------------------------------------------------------------ 4. Une seule étiquette ACTIVE par fiche (même par du SQL direct)
create unique index if not exists crmsql_personnes_etiquettes_un_actif on public.crmsql_personnes_etiquettes (espace_id, personne_id) where actif;
create unique index if not exists crmsql_organisations_etiquettes_un_actif on public.crmsql_organisations_etiquettes (espace_id, organisation_id) where actif;

-- ------------------------------------------------------------------ 5. Les fonctions réécrites en entier (corps lu dans 120 ; seules les lignes dites changent)
-- Les identifiants d'étiquettes reçus : sans doublon, triés ; chacun doit exister dans l'espace et ne pas être archivé (sinon etiquette_introuvable). 129 : la liste doit contenir EXACTEMENT UN type
-- (une étiquette avec un code) : zéro = type_obligatoire, plus d'un = type_unique, une étiquette libre (sans code) = type_obligatoire.
create or replace function public.crmsql_etiquettes_valides(p_etiquettes uuid[]) returns uuid[]
language plpgsql
set search_path = public, pg_temp as $$
declare v uuid[]; v_espace text := public.espace_obligatoire();
begin
  select coalesce(array_agg(distinct e order by e), '{}') into v from unnest(coalesce(p_etiquettes, '{}')) e;
  if exists (select 1 from unnest(v) e where not exists (select 1 from public.crmsql_etiquettes q where q.id = e and q.espace_id = v_espace and q.archive_le is null)) then
    perform public.crmsql_refuser('Étiquette introuvable', 'etiquette_introuvable');
  end if;
  if cardinality(v) = 0 then
    perform public.crmsql_refuser('Choisis le type de la fiche', 'type_obligatoire');
  end if;
  if cardinality(v) > 1 then
    perform public.crmsql_refuser('Une fiche n''a qu''un seul type', 'type_unique');
  end if;
  if not exists (select 1 from public.crmsql_etiquettes q where q.id = v[1] and q.espace_id = v_espace and q.code is not null) then
    perform public.crmsql_refuser('Choisis le type de la fiche', 'type_obligatoire');
  end if;
  return v;
end $$;

-- Une autre fiche NON archivée, dans l'UNE OU L'AUTRE des deux tables (personnes et organisations), dont le nom simplifié est le même (sans majuscules, accents ni espaces en trop) ? Rend l'identifiant
-- de la plus ancienne (cree_le, id), ou null. 129 : p_genre est GARDÉ (même signature : les fonctions de création, de modification et de remise ne sont pas redéfinies) mais ne choisit plus la table.
create or replace function public.crmsql_doublon_nom(p_genre text, p_nom text, p_sauf uuid) returns uuid
language plpgsql stable
set search_path = public, pg_temp as $$
declare v uuid; v_espace text := public.espace_obligatoire(); v_cle text := public.tresorerie_reprise_nom(p_nom);
begin
  select x.id into v from (
    select o.id, o.cree_le from public.crmsql_organisations o
     where o.espace_id = v_espace and o.archive_le is null and o.id is distinct from p_sauf and public.tresorerie_reprise_nom(o.nom) = v_cle
    union all
    select p.id, p.cree_le from public.crmsql_personnes p
     where p.espace_id = v_espace and p.archive_le is null and p.id is distinct from p_sauf and public.tresorerie_reprise_nom(p.nom) = v_cle) x
   order by x.cree_le, x.id limit 1;
  return v;
end $$;

-- Les cinq types protégés de l'espace COURANT. INTERNE : la marque du cadenas est déjà posée par l'appelant. Idempotente ; rend le nombre posé.
-- Teintes : la palette fermée de l'application (crmsql_etiquettes_couleur_liste), les plus proches du dessin validé.
create or replace function public.crmsql_assurer_etiquettes_interne() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); r record; v_n integer := 0; v_i integer;
begin
  for r in select * from (values ('Client particulier', 'client_particulier', '#3fbf7f'), ('Client entreprise', 'client_entreprise', '#8a9bb4'), ('Fournisseur', 'fournisseur', '#fd6455'),
                                 ('Salarié', 'salarie', '#ecbc06'), ('Organisme', 'organisme', '#b98ee0')) as t (nom, code, couleur) loop
    if exists (select 1 from public.crmsql_etiquettes e where e.espace_id = v_espace and e.archive_le is null and e.code is distinct from r.code
                  and public.tresorerie_reprise_nom(e.nom) = public.tresorerie_reprise_nom(r.nom)) then
      perform public.crmsql_refuser('Une étiquette libre porte déjà le nom d''une étiquette protégée : renomme-la d''abord', 'nom_deja_pris');
    end if;
    insert into public.crmsql_etiquettes (nom, couleur, code) values (r.nom, r.couleur, r.code)
    on conflict (espace_id, code) where code is not null do nothing;
    get diagnostics v_i = row_count;
    v_n := v_n + v_i;
  end loop;
  return v_n;
end $$;

-- Pose, dans l'espace courant, les cinq types qui manquent (rien à faire = aucune écriture). Appelée par la migration (un espace à la fois) ET au début de chaque fonction de création
-- (« à la première utilisation »). 129 : le seuil est « les CINQ CODES de type sont tous là » (pas « six codes quelconques » : un rejeu de la 120 qui remettrait d'anciens codes ne doit pas
-- faire croire que l'espace est complet). Pose et retire elle-même la marque du cadenas (celle d'avant est remise).
create or replace function public.crmsql_poser_etiquettes_protegees() returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_espace text := public.espace_obligatoire(); v_marque text := coalesce(current_setting('app.crmsql_porte', true), ''); v_n integer;
begin
  if (select count(*) filter (where e.code = any (array['client_particulier', 'client_entreprise', 'fournisseur', 'salarie', 'organisme']))
        from public.crmsql_etiquettes e where e.espace_id = v_espace) >= 5 then
    return 0;
  end if;
  perform set_config('app.crmsql_porte', '1', true);
  v_n := public.crmsql_assurer_etiquettes_interne();
  perform set_config('app.crmsql_porte', v_marque, true);
  return v_n;
end $$;

-- ------------------------------------------------------------------ 6. Cohérence type / genre : la base reste la dernière barrière (décision 85, même table que GENRE_DU_TYPE côté serveur)
-- Personne : client_particulier, salarie. Organisation : client_entreprise, fournisseur, organisme. Une étiquette sans code (libre) est refusée aussi. Ne vaut que pour un lien ACTIF, à l'insertion
-- ou à l'activation (un lien rendu inactif ne se vérifie pas). Sans security definer : il lit l'étiquette avec les droits de l'appelant.
create or replace function public.crmsql_type_selon_genre() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_code text; v_trouvee boolean; v_permis text[];
begin
  if not new.actif or (tg_op = 'UPDATE' and old.actif) then
    return new;
  end if;
  select e.code, true into v_code, v_trouvee from public.crmsql_etiquettes e where e.espace_id = new.espace_id and e.id = new.etiquette_id;
  if v_trouvee is not true then return new; end if;   -- étiquette absente de cet espace : la clé étrangère par espace refuse (message habituel)
  v_permis := case tg_table_name when 'crmsql_personnes_etiquettes' then array['client_particulier', 'salarie'] else array['client_entreprise', 'fournisseur', 'organisme'] end;
  if v_code is null or v_code <> all (v_permis) then
    raise exception 'Ce type demande une autre fiche : crée-la avec ce type' using errcode = 'P0001', detail = 'type_incoherent';
  end if;
  return new;
end $$;
do $$
declare t text;
begin
  foreach t in array array['crmsql_personnes_etiquettes', 'crmsql_organisations_etiquettes'] loop
    execute format('drop trigger if exists ac_crmsql_type_genre on public.%I', t);
    execute format('create trigger ac_crmsql_type_genre before insert or update on public.%I for each row execute function public.crmsql_type_selon_genre()', t);
  end loop;
end $$;

-- ------------------------------------------------------------------ 7. Droits des fonctions (posés un par un : 007 les redonne à chaque rejeu) ; comme crmsql_garde (120), la fonction du déclencheur reste exécutable par porte seulement
do $$
declare f text; r text;
begin
  foreach f in array array['crmsql_type_selon_genre()', 'crmsql_etiquettes_valides(uuid[])', 'crmsql_doublon_nom(text, text, uuid)', 'crmsql_assurer_etiquettes_interne()', 'crmsql_poser_etiquettes_protegees()'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then
        execute format('revoke all on function public.%s from %I', f, r);
      end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 8. Le semis des cinq types dans CHAQUE espace connu : un espace à la fois (la sécurité par ligne forcée vaut aussi pour le propriétaire)
do $$
declare v_e text; v_avant text := coalesce(current_setting('app.espace_id', true), '');
begin
  perform set_config('lock_timeout', '5s', true);
  foreach v_e in array public.espaces_connus() loop
    perform set_config('app.espace_id', v_e, true);
    perform set_config('app.crmsql_porte', '1', true);
    perform public.crmsql_poser_etiquettes_protegees();
    perform set_config('app.crmsql_porte', '', true);
  end loop;
  perform set_config('app.espace_id', v_avant, true);
end $$;

-- ------------------------------------------------------------------ 9. La vue des échéances : la famille du NOUVEAU modèle vaut « normal » ; « salaires » se lit sur le type « salarie »
-- Texte pris dans la 122 ; TROIS expressions seulement changent (la « famille » d'une ligne du nouveau modèle, la jointure latérale « et » qui ne garde que « salarie », et la lecture de « salaires »
-- qui n'a pas changé d'écriture mais lit maintenant le type). La branche du vieux modèle (s.famille) est IDENTIQUE. Mêmes colonnes (noms, types, ordre), mêmes droits.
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
           case when l.sens is not null then 'normal'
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
        select coalesce(bool_or(c.code = 'salarie'), false) as salarie
          from (select pe.espace_id, pe.etiquette_id from public.crmsql_personnes_etiquettes pe
                 where l.personne_id is not null and pe.espace_id = l.espace_id and pe.personne_id = l.personne_id and pe.actif
                union all
                select oe.espace_id, oe.etiquette_id from public.crmsql_organisations_etiquettes oe
                 where l.organisation_id is not null and oe.espace_id = l.espace_id and oe.organisation_id = l.organisation_id and oe.actif) lien
          join public.crmsql_etiquettes c on c.espace_id = lien.espace_id and c.id = lien.etiquette_id
      ) et on true
     where e.remplacee_le is null and l.archive_le is null
  ) x;

-- ------------------------------------------------------------------ 10. Registre (explication de la table des étiquettes)
select public.structure_debut();
update public.registre_tables set explication = 'La liste des étiquettes des fiches (personnes et organisations) ; ce sont les cinq types de fiche, protégés (code rempli : client_particulier, client_entreprise, fournisseur, salarie, organisme) ; une fiche n''en porte qu''un.'
 where nom_table = 'crmsql_etiquettes';
select public.structure_fin();
select public.preparer_espaces();

-- ------------------------------------------------------------------ 11. Contrôles de fin : le déclencheur du socle est remis, les deux index et le déclencheur de cohérence sont là
do $$
begin
  if not exists (select 1 from pg_trigger t where t.tgrelid = 'public.crmsql_etiquettes'::regclass and t.tgname = 'aa_socle_pas_de_suppression' and t.tgenabled = 'O') then
    raise exception '129 : le déclencheur aa_socle_pas_de_suppression n''est pas remis sur crmsql_etiquettes : tout est annulé';
  end if;
  if (select count(*) from pg_trigger t where t.tgname = 'ac_crmsql_type_genre' and t.tgenabled = 'O') <> 2
     or to_regclass('public.crmsql_personnes_etiquettes_un_actif') is null or to_regclass('public.crmsql_organisations_etiquettes_un_actif') is null then
    raise exception '129 : le déclencheur de cohérence type / genre ou les index d''unicité manquent : tout est annulé';
  end if;
  -- La liste fermée des codes doit être VALIDÉE (jamais « not valid » en silence : une ligne hors liste existerait).
  if not exists (select 1 from pg_constraint k where k.conrelid = 'public.crmsql_etiquettes'::regclass and k.conname = 'crmsql_etiquettes_code_liste' and k.convalidated) then
    raise exception '129 : la liste fermée des codes d''étiquette n''est pas validée (des lignes hors liste existent) : tout est annulé' using errcode = 'P0001', detail = 'liste_non_validee';
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
