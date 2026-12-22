-- 145 : COMPTER SANS VALIDER (brief « Plus de validation ; d'abord les contrôles, ensuite les assignations », PR 1 « base et porte », 22/12/2026 ; tout est ÉTEINT).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après identiques
-- (scripts/145-comptage.sql), dans chaque espace qui a le module Achats. 100, 104, 113 et 142 DOIVENT Y ÊTRE INSTALLÉES D'ABORD (garde ci-dessous : erreur claire, rien n'est changé).
-- Le code marche SANS elle (le serveur dit « pas encore installé ») : pas d'ordre entre installation et mise en ligne.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- Décisions du propriétaire (22/12/2026) : « la notion même de valider disparaît. Rien ne la remplace » ; une facture COMPTE (prix, hausses, budgets, « IBAN connu ») quand ses
-- contrôles sont verts ou acquittés ; d'abord les contrôles, ensuite les assignations ; « l'alerte revient » : la facture garde ses assignations et continue de compter.
--
-- Ce que fait ce fichier (AJOUT SEUL : aucune ligne existante n'est lue en écriture ni modifiée, aucun corps de fonction ou de vue existant n'est redéfini) :
--   a. `sans_validation_actif()` : L'INTERRUPTEUR de mise en service, UN seul pour « compter sans valider » et pour « d'abord les contrôles ». Créé ÉTEINT, seulement s'il
--      n'existe pas : un rejeu ne le remet jamais à éteint. Ce n'est pas un réglage d'écran : l'orchestrateur l'allume par une commande, espace par espace, avec l'accord du
--      propriétaire : « create or replace function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select true $f$; »
--   b. `factures_compter(facture, agence, qui, qui_id)` : fait COMPTER une facture « à traiter » en posant LA MÊME décision que `decider_facture` (041) par LE MÊME déclencheur de
--      la vue `factures` (074 : agence obligatoire, fournisseur déduit de l'agence, ligne dans `factures_decisions`, lignes rattachées aux articles), mais SANS motif ni alertes :
--      le statut interne `acceptee` ne veut plus dire « une personne a validé » mais « cette facture a passé ses contrôles une fois et son agence est connue : elle compte ».
--      C'est le SERVEUR qui recalcule les contrôles de la facture juste avant (functions/src/base/compter-facture.js) ; la base ne calcule aucun contrôle. Une seule ceinture ici :
--      un IBAN déclaré faux ailleurs (041) demande un acquittement EN VIGUEUR du point « iban » (142).
--      Voies : l'écran et les assistants d'UNE PERSONNE ; n8n et tous les robots sont refusés (la voie de la routine sera ouverte par une autre PR, pas ici).
--      Rend TOUJOURS { comptee, deja, raison } ; jamais une erreur brute pour un cas prévu. Raisons : pas_allume, voie_refusee, personne_obligatoire, facture_introuvable,
--      facture_rejetee, agence_a_choisir, iban_faux_ailleurs_non_acquitte, doublon_meme_numero, et le code simple d'un refus du déclencheur (agence_inactive, agence_introuvable,
--      ligne_sans_designation, rattachement_impossible, chantier_termine…). Interblocage et délai dépassé : rendus tels quels (l'appelant recommence).
--      Une ligne au journal par l'action EXISTANTE « modification » : apres = { quoi: 'comptage', origine: 'agence', decision_id } (l'Historique saura, sans deviner, quelles
--      décisions ont été posées par le logiciel).
--   c. `assignations_ouvertes(facture)` : LA règle d'ordre, à UN seul endroit.
--   d. Deux déclencheurs « avant ajout » qui l'appellent, et rien d'autre (aucune fonction du cœur n'est redéfinie) : sur `affectations_achats` (origine « personne » seulement :
--      le miroir du cadre « Chantier » passe) et sur `validations_ia` (case « bl » d'une facture, origine autre que « ia_auto »). Refus : P0001, detail « controles_d_abord ».
--      Ils s'appellent « bb_… » : PostgreSQL joue les déclencheurs d'un même moment par ordre alphabétique, donc APRÈS les cadenas « ba_… » de 100 et de 104 (qui refusent déjà
--      les robots, n8n et les écritures directes).
--   e. `v_factures_comptage` (security_invoker) : par facture non rejetée : comptee, comptee_le et comptee_par (la PREMIÈRE décision « accepter », par `rang` ; vides si la facture
--      ne compte pas aujourd'hui), assignations_ouvertes. Calcul simple : « le plus ancien par groupe ».
--   f. Droits : `porte` seul exécute et lit ; rien pour robot_reflets, indicateurs, robot_courrier, robot_lecture.
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 100, 104, 113 et 142 (garde ci-dessous). APRÈS UN REJEU DE 100 OU DE 104 : REJOUER 145 (ses déclencheurs sont reposés par « drop trigger if exists » puis
--       « create trigger »). Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 145 (ses « revoke » reprennent ce que 007 redonne).
--   (2) Retour arrière : scripts/145-revenir.sql (retire déclencheurs, fonctions, vue et interrupteur ; ne touche AUCUNE décision déjà posée : une facture comptée le reste).
--   (3) AVANT d'allumer l'interrupteur dans un espace : vérifier que la voie directe de n8n est fermée (`fermer_voie_n8n`, 023) ; sinon un workflow branché directement sur la
--       base pourrait encore écrire le statut dans la vue `factures` (limite connue, en-tête de 041).
--   (4) Le serveur ne distingue pas éditeur et lecteur d'un espace (limite connue).
-- Rejouable (create or replace, déclencheurs « drop … if exists » puis création, droits recalculés, interrupteur gardé). Prouvée par le test 145_compter_sans_valider.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.affectations_achats') is null or to_regprocedure('public.affectations_achats_garde()') is null then
    raise exception '145 demande la migration 100 (affectations) : installer 100 d''abord';
  end if;
  if to_regclass('public.validations_ia') is null or to_regclass('public.propositions_ia') is null or to_regprocedure('public.validations_ia_garde()') is null then
    raise exception '145 demande la migration 104 (état des factures, cases) : installer 104 d''abord';
  end if;
  if not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname = 'rejeter_facture') then
    raise exception '145 demande la migration 113 (rejet des factures) : installer 113 d''abord';
  end if;
  if to_regclass('public.v_factures_points_acquittes') is null then
    raise exception '145 demande la migration 142 (points acquittés) : installer 142 d''abord';
  end if;
  if to_regclass('public.factures_identite') is null or to_regclass('public.factures') is null or to_regclass('public.factures_decisions') is null
     or to_regclass('public.etablissements_fournisseur') is null
     or to_regprocedure('public.statut_de_facture(uuid)') is null or to_regprocedure('public.iban_faux_ailleurs(text, text)') is null
     or to_regprocedure('public.personne_id(text)') is null or to_regprocedure('public.est_personne_valide(text)') is null
     or to_regprocedure('public.facture_main_voie_permise()') is null or to_regprocedure('public.utilisateur_courant()') is null
     or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '145 demande les migrations 001, 004, 009, 022, 041, 074, 121 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- ------------------------------------------------------------------ a. L'interrupteur (créé ÉTEINT, seulement s'il n'existe pas : jamais remis à éteint par un rejeu ; modèle 114)
do $$ begin
  if to_regprocedure('public.sans_validation_actif()') is null then
    execute 'create function public.sans_validation_actif() returns boolean language sql stable parallel safe as $f$ select false $f$';
  end if;
end $$;
comment on function public.sans_validation_actif() is 'L''interrupteur « plus de validation » de cet espace : éteint à l''installation ; allumé seulement par l''orchestrateur, avec l''accord du propriétaire. Allumé : une facture compte quand ses contrôles sont passés et son agence choisie (factures_compter), et les assignations attendent les contrôles (assignations_ouvertes).';

-- ------------------------------------------------------------------ c. La règle d'ordre (écrite AVANT b et d, qui la lisent)
-- La règle « d'abord les contrôles, ensuite les assignations » vit ICI et nulle part ailleurs. Le jour où un espace doit pouvoir ranger avant la fin des contrôles
-- (deux personnes), c'est cette fonction qui lira son réglage.
create or replace function public.assignations_ouvertes(p_facture_id uuid) returns boolean
language sql stable
set search_path = public, pg_temp as $$
  select not public.sans_validation_actif() or public.statut_de_facture(p_facture_id) = 'acceptee'
$$;
comment on function public.assignations_ouvertes(uuid) is 'LA règle d''ordre, à un seul endroit : une facture se range (chantiers, bons de livraison, catégories) quand elle a passé ses contrôles une fois (elle compte). Interrupteur éteint : toujours vrai (comme avant).';

-- ------------------------------------------------------------------ b. Faire compter une facture (droits de l'appelant, jamais « security definer » ; rôle porte seulement)
create or replace function public.factures_compter(p_facture_id uuid, p_etablissement_id uuid, p_qui text, p_qui_id uuid default null)
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_courant text := public.utilisateur_courant();
  v_qui text := btrim(coalesce(p_qui, ''));
  v_qui_id uuid;
  v_statut public.statut_facture;
  v_iban text; v_siren text;
  v_n integer; v_decision uuid;
  v_etat text; v_detail text;
begin
  -- La voie : l'écran ou l'assistant d'une personne ; jamais n8n ni un robot (liste POSITIVE, 121). La personne : celle de la séance (posée par la porte d'après le jeton).
  if not public.facture_main_voie_permise() then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'voie_refusee');
  end if;
  if v_courant is null or not public.est_personne_valide(v_courant) or (char_length(v_qui) > 0 and lower(v_qui) <> lower(v_courant)) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'personne_obligatoire');
  end if;
  v_qui := v_courant;
  if not public.sans_validation_actif() then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'pas_allume');
  end if;

  -- Le verrou de la fiche, puis son état (une facture d'un autre espace est invisible : introuvable).
  perform 1 from public.factures_identite i where i.id = p_facture_id for update;
  if not found then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'facture_introuvable');
  end if;
  v_statut := public.statut_de_facture(p_facture_id);
  if v_statut = 'refusee' then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'facture_rejetee');
  end if;
  -- Elle compte déjà : rien d'écrit, même si l'agence demandée est une autre (changer l'agence d'une facture qui compte est un autre geste).
  if v_statut = 'acceptee' then
    return jsonb_build_object('comptee', true, 'deja', true, 'raison', null);
  end if;
  if p_etablissement_id is null then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_a_choisir');
  end if;
  -- Une agence inconnue (ou d'un autre espace : invisible) : refus nommé, avant toute écriture (sinon la base répondrait par une erreur brute de clé étrangère).
  if not exists (select 1 from public.etablissements_fournisseur e where e.id = p_etablissement_id) then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_introuvable');
  end if;
  -- LA ceinture de la base (même règle que decider_facture, 041, avec la trace d'aujourd'hui) : un IBAN déclaré faux pour un AUTRE fournisseur demande un acquittement
  -- EN VIGUEUR du point « iban » de cette facture (142).
  select f.iban_normalise, f.fournisseur_siren into v_iban, v_siren from public.factures f where f.id = p_facture_id;
  if v_iban is not null and public.iban_faux_ailleurs(v_iban, v_siren)
     and not exists (select 1 from public.v_factures_points_acquittes a where a.facture_id = p_facture_id and a.controle = 'iban') then
    return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'iban_faux_ailleurs_non_acquitte');
  end if;

  v_qui_id := coalesce(p_qui_id, public.personne_id(v_qui));
  begin
    -- LA MÊME mise à jour de la vue que decider_facture (041) : le déclencheur factures_vue_modifier (074) vérifie l'agence (fusionnée : sa cible), pose le fournisseur,
    -- écrit la décision et rattache les lignes aux articles. Le chantier n'est pas touché. Jamais de motif ni d'alertes : la trace est le journal des acquittements (142).
    update public.factures set
      statut = 'acceptee', motif_refus = null, decide_par = v_qui, decide_par_id = v_qui_id,
      etablissement_id = p_etablissement_id,
      acceptee_malgre_alerte = false, alertes_a_la_decision = null, motif_acceptation = null
    where id = p_facture_id and statut = 'a_valider';
    get diagnostics v_n = row_count;
    if v_n <> 1 then
      raise exception 'Comptage impossible' using errcode = 'P0001', detail = 'comptage_impossible';
    end if;
    select d.id into v_decision from public.factures_decisions d
     where d.facture_id = p_facture_id and d.decision = 'accepter' order by d.rang desc limit 1;
    perform public.journaliser_modification('factures', p_facture_id, 'modification', v_qui, v_qui_id, null,
      jsonb_build_object('quoi', 'comptage', 'origine', 'agence', 'decision_id', v_decision));
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
    -- Interblocage, annulation, délai dépassé, verrou indisponible : rendus tels quels (l'appelant recommence) ; jamais avalés.
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    -- Une autre facture de ce fournisseur porte déjà ce numéro (index uniques de 004) : un refus NOMMÉ, jamais l'erreur brute.
    if v_etat = '23505' then
      return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'doublon_meme_numero');
    end if;
    -- L'agence a disparu entre la vérification et l'écriture (clé étrangère) : le même refus nommé.
    if v_etat = '23503' then
      return jsonb_build_object('comptee', false, 'deja', false, 'raison', 'agence_introuvable');
    end if;
    if v_etat = 'P0001' and coalesce(v_detail, '') ~ '^[a-z_]{1,60}$' then
      return jsonb_build_object('comptee', false, 'deja', false, 'raison', case v_detail when 'agence_obligatoire' then 'agence_a_choisir' else v_detail end);
    end if;
    raise;
  end;
  return jsonb_build_object('comptee', true, 'deja', false, 'raison', null, 'decision_id', v_decision);
end $$;
comment on function public.factures_compter(uuid, uuid, text, uuid) is 'Fait compter une facture « à traiter » (statut interne acceptee) sans geste de validation : même décision et même déclencheur que decider_facture, sans motif ni alertes. Le serveur a recalculé les contrôles juste avant ; la base garde une ceinture (IBAN déclaré faux ailleurs : point « iban » acquitté). Rend { comptee, deja, raison }. Une personne (écran, assistant) ; jamais n8n ni un robot.';

-- ------------------------------------------------------------------ d. Les deux déclencheurs de la règle d'ordre (« bb_ » : joués APRÈS les cadenas « ba_ » de 100 et de 104)
-- 1. Les réponses « Où ? » et « Quoi ? » (chantiers, Stock, « Aucun chantier », partage, catégories ; toute la facture, un bon, une ligne) : seul le geste d'UNE PERSONNE est
--    refusé. La copie du cadre « Chantier » (origine cadre_chantier) passe : elle recopie un chantier déjà posé, et son déclencheur avalerait le refus en silence.
create or replace function public.affectations_achats_controles_d_abord() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.origine = 'personne' then
    if not public.assignations_ouvertes(new.facture_id) then
      raise exception 'D''abord les contrôles et l''agence : cette facture ne compte pas encore' using errcode = 'P0001', detail = 'controles_d_abord';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists bb_affectations_achats_controles_d_abord on public.affectations_achats;
create trigger bb_affectations_achats_controles_d_abord before insert on public.affectations_achats
  for each row execute function public.affectations_achats_controles_d_abord();

-- 2. La case « bl » d'une facture (« Aucun BL »). validations_ia n'a PAS de colonne facture_id : la facture se lit par la proposition. La case « chantier » passe par
--    affecter_facture (donc par le déclencheur 1) AVANT d'écrire ici ; la case « agence » est déjà fermée (104). Une validation automatique (ia_auto, robot des règles) passe :
--    ce n'est pas le geste d'une personne.
create or replace function public.validations_ia_controles_d_abord() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare v_case text; v_type text; v_cle text;
begin
  if new.origine is distinct from 'ia_auto' then
    select p.case_code, p.objet_type, p.objet_cle into v_case, v_type, v_cle from public.propositions_ia p where p.id = new.proposition_id;
    if found and v_type = 'facture' and v_case = 'bl' then
      if not public.assignations_ouvertes(v_cle::uuid) then
        raise exception 'D''abord les contrôles et l''agence : cette facture ne compte pas encore' using errcode = 'P0001', detail = 'controles_d_abord';
      end if;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists bb_validations_ia_controles_d_abord on public.validations_ia;
create trigger bb_validations_ia_controles_d_abord before insert on public.validations_ia
  for each row execute function public.validations_ia_controles_d_abord();

-- ------------------------------------------------------------------ e. La vue (security_invoker ; calcul simple : « le plus ancien par groupe »)
create or replace view public.v_factures_comptage with (security_invoker = true) as
select i.espace_id, i.id as facture_id,
       s.statut = 'acceptee' as comptee,
       case when s.statut = 'acceptee' then p.decide_le end as comptee_le,
       case when s.statut = 'acceptee' then p.decide_par end as comptee_par,
       public.assignations_ouvertes(i.id) as assignations_ouvertes
  from public.factures_identite i
 cross join lateral (select public.statut_de_facture(i.id) as statut) s
  left join lateral (select d.decide_le, d.decide_par from public.factures_decisions d
                      where d.facture_id = i.id and d.decision = 'accepter' order by d.rang asc limit 1) p on true
 where s.statut <> 'refusee';
comment on view public.v_factures_comptage is 'Par facture non rejetée : comptee (elle compte dans les prix, les hausses et les budgets), comptee_le et comptee_par (la PREMIÈRE fois qu''elle a compté ; vides si elle ne compte pas aujourd''hui), assignations_ouvertes (la règle d''ordre).';

-- ------------------------------------------------------------------ f. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.v_factures_comptage from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_factures_comptage to porte;
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig, p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
              and p.proname in ('sans_validation_actif', 'assignations_ouvertes', 'factures_compter', 'affectations_achats_controles_d_abord', 'validations_ia_controles_d_abord') loop
    execute format('revoke all on function %s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f.sig);
    -- La porte exécute le comptage, la règle d'ordre et l'interrupteur (les déclencheurs les lisent avec les droits de l'appelant) ; personne n'appelle les fonctions de déclencheur.
    if f.proname in ('sans_validation_actif', 'assignations_ouvertes', 'factures_compter') then
      execute format('grant execute on function %s to porte', f.sig);
    end if;
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
