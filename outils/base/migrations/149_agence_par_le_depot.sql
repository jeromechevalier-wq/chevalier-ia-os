-- 149 : L'AGENCE TROUVÉE PAR LE LOGICIEL D'APRÈS LE DÉPÔT IMPRIMÉ (brief « L'agence du fournisseur remplie toute seule, par le dépôt », PR AD2 « base », 22/12/2026).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après (scripts/149-comptage.sql),
-- dans chaque espace qui a le module Achats. 005, 021, 088 et 104 DOIVENT Y ÊTRE INSTALLÉES D'ABORD (garde ci-dessous : erreur claire, rien n'est changé).
-- Le code marche SANS elle (le serveur dit « pas encore installé » ; la création d'une agence garde l'ancien chemin, sans code postal) : pas d'ordre entre installation et mise en ligne.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
--
-- Décisions du propriétaire (22/12/2026) : l'agence d'une facture = le DÉPÔT imprimé (l'endroit où la marchandise a été prise) ; « notre logiciel ne fait pas de suppositions » ;
-- une valeur choisie par une personne n'est JAMAIS écrasée par le robot ; le logiciel ne crée JAMAIS une agence tout seul (un clic d'une personne : PR AD4).
--
-- Ce que fait ce fichier (AJOUT SEUL : aucune ligne existante n'est modifiée ; trois colonnes neuves, toutes vides) :
--   1. `etablissements_fournisseur.code_postal` (nul ou 5 chiffres) : le code postal d'une agence, pour ne jamais confondre deux communes du même nom. TOUTES les agences existantes
--      restent à nul : rien n'est rempli d'office.
--   2. `modifier_agence` (021) accepte la clé `code_postal` (même contrôle, même journal : avant / après) ; rien d'autre ne change dans son corps.
--   3. `creer_agence_avec_code_postal(siret, siren, nom fournisseur, nom agence, ville, code postal, qui, qui_id)` : crée l'agence par `creer_agence_et_fournisseur` (005, INCHANGÉE :
--      même signature, mêmes appelants, test 05) puis, SEULEMENT si l'agence vient d'être créée, pose son code postal par `modifier_agence`. Une agence déjà connue n'est jamais touchée.
--      (Pourquoi une fonction à part et non un 8e paramètre de 005 : deux versions du même nom rendent l'appel nommé de la porte « ambigu » (porte-requetes.js, sqlRpc), et un
--      rejeu de 005 seule recréerait l'ancienne version à côté de la nouvelle.)
--   4. `propositions_ia.raison` et `propositions_ia.preuve` : POURQUOI le logiciel a trouvé (ou n'a pas trouvé) l'agence d'une facture, et ce qu'il a lu (le dépôt : code postal, ville,
--      adresse ; ou, pour le secours par le SIRET, la règle 1, 2 ou 3 et le SIRET). Liste fermée des raisons :
--        trouvées      : depot_une_agence, siret_secours (une agence proposée, `valeur_proposee` non nulle) ;
--        abstentions   : depot_plusieurs_agences, depot_sans_agence, agences_sans_ville, pas_de_depot_ni_siret, siret_plusieurs_villes, fournisseur_sans_agence (`valeur_proposee` nulle).
--      Une garde (bb_propositions_ia_raison_garde) réserve ces deux colonnes à la porte ci-dessous : ni l'écran, ni un assistant, ni n8n ne les écrivent.
--   5. `proposer_agence_facture(facture, agence, raison, preuve, déclencheur)` : LA porte d'écriture de l'agence trouvée. Voie du robot des règles SEULEMENT (personne ET « par où »
--      = robot:regles, posés par le serveur : porte-base.js, voie robot_regles, sans entrée HTTP). Elle n'écrit qu'une ligne de `propositions_ia` (case agence), JAMAIS l'agence de la
--      facture, jamais une décision. Elle range `mode_lu` (le réglage de l'IA du fournisseur pour la case agence, lu dans reglages_ia, 088 ; sans ligne : manuel) : la proposition est
--      faite dans tous les modes. Une nouvelle ligne SEULEMENT si la valeur ou la raison change.
--      Rend TOUJOURS { ecrite, refus, proposition_id, agence_id } ; jamais une erreur brute pour un cas prévu. Refus : voie_refusee, declencheur_invalide, raison_invalide,
--      preuve_invalide, facture_introuvable, facture_rejetee, deja_choisie_par_une_personne (la facture compte déjà : statut acceptee, seul choix d'une personne rangé aujourd'hui),
--      agence_introuvable, agence_inactive, agence_autre_fournisseur (contre fournisseur_facture_ia, 104), proposition_figee (104 : la case a déjà été jugée),
--      case_non_attendue, meme_proposition (réponse calme : rien n'est écrit).
--      Une agence fusionnée est remplacée par sa cible (comme agenceEffective de js/modules/achatsfactures/agences.js).
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 005, 021, 088 et 104 (garde ci-dessous). APRÈS UN REJEU DE 021 : REJOUER 149 (021 remet modifier_agence sans le code postal). APRÈS UN REJEU DE 104 : rejouer 149
--       (déclencheurs reposés par « drop trigger if exists » puis « create trigger »). Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 149.
--   (2) Retour arrière : scripts/149-revenir.sql (retire la porte, la garde, la fonction de création, les contraintes ; remet modifier_agence de 021 mot pour mot ; ne supprime AUCUNE
--       ligne ni aucune colonne : les propositions déjà rangées et les codes postaux déjà posés restent).
--   (3) Rien ne s'allume : aucune facture ne change d'agence, aucune décision n'est posée. Le serveur appellera la porte dans la PR AD3.
-- Rejouable (colonnes « if not exists », create or replace, déclencheurs « drop … if exists » puis création, contraintes reposées, droits recalculés).
-- Prouvée par le test 149_agence_par_le_depot.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.propositions_ia') is null or to_regclass('public.validations_ia') is null or to_regprocedure('public.propositions_ia_garde()') is null
     or to_regprocedure('public.assurer_cases_facture(uuid, text)') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null
     or to_regprocedure('public.statut_facture_ia(uuid)') is null then
    raise exception '149 demande la migration 104 (état des factures, cases) : installer 104 d''abord';
  end if;
  if to_regclass('public.reglages_ia') is null or not ('robot:regles' = any (public.acteurs_sans_personne())) then
    raise exception '149 demande la migration 088 (reglages_ia, robot:regles) : installer 088 d''abord';
  end if;
  if to_regprocedure('public.creer_agence_et_fournisseur(text, text, text, text, text, text, uuid)') is null
     or to_regprocedure('public.modifier_agence(uuid, jsonb, text, uuid)') is null or to_regprocedure('public.agence_en_double(uuid, text, text, text, uuid)') is null
     or to_regprocedure('public.controler_siret_agence(text, text)') is null then
    raise exception '149 demande les migrations 005 et 021 (création et modification des agences) : installer 005 et 021 d''abord';
  end if;
  if to_regclass('public.etablissements_fournisseur') is null or to_regclass('public.factures_identite') is null
     or to_regprocedure('public.par_ou_courant()') is null or to_regprocedure('public.utilisateur_courant()') is null or to_regprocedure('public.espace_courant()') is null
     or to_regprocedure('public.espace_obligatoire()') is null or to_regprocedure('public.journaliser_modification(text, uuid, text, text, uuid, jsonb, jsonb)') is null
     or to_regprocedure('public.poser_contrainte_liste(text, text, text)') is null or to_regprocedure('public.remplir_mode_emploi()') is null
     or to_regprocedure('public.preparer_espaces()') is null
     or not exists (select 1 from pg_roles where rolname = 'robot_courrier') or not exists (select 1 from pg_roles where rolname = 'robot_lecture') then
    raise exception '149 demande les migrations 001, 002, 004, 009, 012, 013, 050 et les rôles robot_courrier (054) et robot_lecture (058)';
  end if;
end $$;

-- Les deux tables touchées sont verrouillées d'abord (5 secondes au plus : sinon rien n'est changé, on relance plus tard).
do $$ begin
  perform set_config('lock_timeout', '5s', true);
  lock table public.etablissements_fournisseur in access exclusive mode;
  lock table public.propositions_ia in access exclusive mode;
end $$;

-- ------------------------------------------------------------------ 1. Le code postal d'une agence (nul ou 5 chiffres ; toutes les agences existantes restent à nul)
alter table public.etablissements_fournisseur add column if not exists code_postal text;
comment on column public.etablissements_fournisseur.code_postal is 'Le code postal de l''agence (5 chiffres), vide s''il n''est pas connu. Sert à ne pas confondre deux communes du même nom quand le logiciel cherche l''agence du dépôt imprimé sur une facture.';
select public.poser_contrainte_liste('etablissements_fournisseur', 'etablissements_fournisseur_code_postal_liste', 'code_postal is null or code_postal ~ ''^[0-9]{5}$''');

-- ------------------------------------------------------------------ 2. modifier_agence (021) : la clé code_postal en plus (le reste du corps est celui de 021, mot pour mot)
create or replace function public.modifier_agence(p_id uuid, p_champs jsonb, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant public.etablissements_fournisseur%rowtype;
  v_siren text;
  v_inconnue text;
  v_nom text;
  v_ville text;
  v_siret text;
  v_cp text;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Agence : l''identité de la personne (qui) est obligatoire' using errcode = 'P0001', detail = 'qui_obligatoire';
  end if;
  if p_champs is null or jsonb_typeof(p_champs) <> 'object' then
    raise exception 'Agence : un objet JSON est attendu' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select k into v_inconnue from jsonb_object_keys(p_champs) k where k <> all (array['nom_agence', 'ville', 'siret', 'code_postal']) order by k limit 1;
  if v_inconnue is not null then
    raise exception 'Agence : ce champ ne se modifie pas ici (%)', v_inconnue using errcode = 'P0001', detail = 'champ_non_modifiable';
  end if;
  if exists (select 1 from jsonb_each(p_champs) x where jsonb_typeof(x.value) not in ('string', 'null')) then
    raise exception 'Agence : chaque champ doit être un texte' using errcode = 'P0001', detail = 'champs_invalides';
  end if;
  select * into v_avant from public.etablissements_fournisseur e where e.id = p_id for update;
  if not found then
    raise exception 'Agence introuvable' using errcode = 'P0001', detail = 'agence_introuvable';
  end if;
  if not v_avant.actif or v_avant.fusionne_dans is not null then
    raise exception 'Cette agence n''est plus active' using errcode = 'P0001', detail = 'agence_inactive';
  end if;
  select f.siren into v_siren from public.fournisseurs f where f.id = v_avant.fournisseur_id;
  -- Même verrou que creer_agence_et_fournisseur (005) quand le fournisseur a un SIREN : une création et une modification ne se croisent pas.
  perform pg_advisory_xact_lock(hashtextextended('fournisseur:' || public.espace_obligatoire() || ':' || coalesce(v_siren, 'id:' || v_avant.fournisseur_id::text), 0));
  v_nom := v_avant.nom_agence;
  v_ville := v_avant.ville;
  v_siret := v_avant.siret;
  v_cp := v_avant.code_postal;
  if p_champs ? 'nom_agence' then v_nom := nullif(btrim(regexp_replace(coalesce(p_champs ->> 'nom_agence', ''), '\s+', ' ', 'g')), ''); end if;
  if p_champs ? 'ville' then v_ville := nullif(btrim(regexp_replace(coalesce(p_champs ->> 'ville', ''), '\s+', ' ', 'g')), ''); end if;
  -- 149 : le code postal (les espaces sont retirés : « 04 000 » = « 04000 ») ; vide = nul ; sinon exactement 5 chiffres.
  if p_champs ? 'code_postal' then
    v_cp := nullif(regexp_replace(coalesce(p_champs ->> 'code_postal', ''), '\s+', '', 'g'), '');
    if v_cp is not null and v_cp !~ '^[0-9]{5}$' then
      raise exception 'Agence : le code postal a 5 chiffres' using errcode = 'P0001', detail = 'code_postal_invalide';
    end if;
  end if;
  if char_length(coalesce(v_nom, '')) > 200 or char_length(coalesce(v_ville, '')) > 200 then
    raise exception 'Agence : texte trop long (200 caractères au plus)' using errcode = 'P0001', detail = 'texte_trop_long';
  end if;
  if p_champs ? 'siret' then
    v_siret := public.controler_siret_agence(p_champs ->> 'siret', v_siren);
    -- Un SIRET déjà rempli ne change plus (même refus que la garde cle_metier_garde de 020, dit AVANT d'écrire).
    if v_avant.siret is not null and v_siret is distinct from v_avant.siret then
      raise exception 'Ce champ ne change plus après sa création.' using errcode = 'P0001', detail = 'cle_metier_figee', hint = 'etablissements_fournisseur.siret';
    end if;
  end if;
  if v_siret is null and v_nom is null then
    raise exception 'Sans SIRET, le nom de l''agence est obligatoire' using errcode = 'P0001', detail = 'agence_non_identifiable';
  end if;
  if v_nom is not distinct from v_avant.nom_agence and v_ville is not distinct from v_avant.ville and v_siret is not distinct from v_avant.siret
     and v_cp is not distinct from v_avant.code_postal then
    return;   -- rien de changé : rien d'écrit
  end if;
  if public.agence_en_double(v_avant.fournisseur_id, case when v_siret is distinct from v_avant.siret then v_siret end,
                             case when v_nom is distinct from v_avant.nom_agence or v_ville is distinct from v_avant.ville then v_nom end, v_ville, p_id) then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end if;
  begin
    update public.etablissements_fournisseur set nom_agence = v_nom, ville = v_ville, siret = v_siret, code_postal = v_cp where id = p_id;
  exception when unique_violation then
    raise exception 'Cette agence existe déjà' using errcode = 'P0001', detail = 'agence_en_double';
  end;
  perform public.journaliser_modification('etablissements_fournisseur', p_id, 'modification', p_qui, p_qui_id,
    jsonb_build_object('nom_agence', v_avant.nom_agence, 'ville', v_avant.ville, 'siret', v_avant.siret, 'code_postal', v_avant.code_postal),
    jsonb_build_object('nom_agence', v_nom, 'ville', v_ville, 'siret', v_siret, 'code_postal', v_cp));
end $$;

-- ------------------------------------------------------------------ 3. Créer une agence AVEC son code postal (le bouton « Créer l'agence de <ville> », PR AD4 ; l'outil de l'assistant)
-- Le code postal est contrôlé AVANT toute création (rien n'est créé s'il est faux). Agence déjà connue (même SIRET, ou même nom et même ville sans SIRET) : rendue telle quelle,
-- son code postal n'est JAMAIS touché (« existait » vrai). Droits de l'appelant (jamais « security definer ») ; rôle porte seulement.
create or replace function public.creer_agence_avec_code_postal(p_siret text, p_siren text, p_nom_fournisseur text, p_nom_agence text, p_ville text, p_code_postal text,
                                                                p_qui text, p_qui_id uuid default null)
returns table(agence_id uuid, entreprise_id uuid, existait boolean) language plpgsql
set search_path = public, pg_temp as $$
declare
  v_cp text := nullif(regexp_replace(coalesce(p_code_postal, ''), '\s+', '', 'g'), '');
  v_ag uuid; v_ent uuid; v_existait boolean;
begin
  if v_cp is not null and v_cp !~ '^[0-9]{5}$' then
    raise exception 'Agence : le code postal a 5 chiffres' using errcode = 'P0001', detail = 'code_postal_invalide';
  end if;
  select x.agence_id, x.entreprise_id, x.existait into v_ag, v_ent, v_existait
    from public.creer_agence_et_fournisseur(p_siret, p_siren, p_nom_fournisseur, p_nom_agence, p_ville, p_qui, p_qui_id) x;
  if v_cp is not null and not v_existait then
    perform public.modifier_agence(v_ag, jsonb_build_object('code_postal', v_cp), p_qui, p_qui_id);
  end if;
  return query select v_ag, v_ent, v_existait;
end $$;
comment on function public.creer_agence_avec_code_postal(text, text, text, text, text, text, text, uuid) is 'Crée une agence (et son entreprise si besoin) par creer_agence_et_fournisseur (005), puis pose son code postal SEULEMENT si elle vient d''être créée (une agence déjà connue n''est jamais touchée). Une personne (écran, assistant) : jamais le logiciel tout seul.';

-- ------------------------------------------------------------------ 4. La raison et la preuve d'une proposition d'agence (colonnes vides pour toutes les lignes existantes)
alter table public.propositions_ia add column if not exists raison text;
alter table public.propositions_ia add column if not exists preuve jsonb;
comment on column public.propositions_ia.raison is 'Case agence : pourquoi le logiciel a trouvé l''agence (depot_une_agence, siret_secours) ou ne l''a pas remplie (depot_plusieurs_agences, depot_sans_agence, agences_sans_ville, pas_de_depot_ni_siret, siret_plusieurs_villes, fournisseur_sans_agence). Vide pour les autres lignes. Écrite seulement par proposer_agence_facture.';
comment on column public.propositions_ia.preuve is 'Case agence : ce que le logiciel a lu sur la facture (le dépôt : code_postal, ville, adresse ; ou le secours par le SIRET : regle 1, 2 ou 3 et siret). Texte imprimé, borné. Vide sinon.';
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_raison_liste',
  'raison is null or (case_code = ''agence'' and ((raison = any (array[''depot_une_agence'', ''siret_secours'']) and valeur_proposee is not null)'
  || ' or (raison = any (array[''depot_plusieurs_agences'', ''depot_sans_agence'', ''agences_sans_ville'', ''pas_de_depot_ni_siret'', ''siret_plusieurs_villes'', ''fournisseur_sans_agence'']) and valeur_proposee is null)))');
select public.poser_contrainte_liste('propositions_ia', 'propositions_ia_preuve_liste',
  'preuve is null or (raison is not null and jsonb_typeof(preuve) = ''object'' and octet_length(preuve::text) <= 1200)');

-- La garde : la raison et la preuve ne s'écrivent que par proposer_agence_facture (marque posée dans sa transaction, voie du robot des règles). « bb_ » : jouée APRÈS le cadenas
-- « ba_propositions_ia_garde » de 104 (PostgreSQL joue les déclencheurs d'un même moment par ordre alphabétique).
create or replace function public.propositions_ia_raison_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
begin
  if new.raison is not null or new.preuve is not null then
    if coalesce(nullif(current_setting('app.proposer_agence_ia', true), ''), '') is distinct from new.objet_cle
       or public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
      raise exception 'propositions_ia : la raison d''une agence trouvée ne s''écrit que par le robot des règles' using errcode = 'P0001', detail = 'raison_hors_porte';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists bb_propositions_ia_raison_garde on public.propositions_ia;
create trigger bb_propositions_ia_raison_garde before insert on public.propositions_ia for each row execute function public.propositions_ia_raison_garde();

-- ------------------------------------------------------------------ 5. LA porte : proposer l'agence d'une facture (droits de l'appelant ; rôle porte ; voie du robot des règles seulement)
create or replace function public.proposer_agence_facture(p_facture_id uuid, p_agence_id uuid, p_raison text, p_preuve jsonb, p_declencheur text default 'lecture')
returns jsonb language plpgsql
set search_path = public, pg_temp as $$
declare
  v_statut text;
  v_four uuid;
  v_agence uuid;
  v_ag public.etablissements_fournisseur%rowtype;
  v_mode text;
  v_der_valeur text; v_der_raison text;
  v_id uuid;
  v_etat text; v_detail text;
  v_refus jsonb := jsonb_build_object('ecrite', false, 'proposition_id', null, 'agence_id', null);
begin
  -- La voie : SEULEMENT le robot des règles (personne ET « par où », posés par le serveur ; aucune entrée HTTP). L'écran, les assistants, n8n et les autres robots sont refusés.
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    return v_refus || jsonb_build_object('refus', 'voie_refusee');
  end if;
  if p_declencheur is null or p_declencheur not in ('lecture', 'relecture', 'rattrapage') then
    return v_refus || jsonb_build_object('refus', 'declencheur_invalide');
  end if;
  -- La raison et l'agence vont ensemble : une raison « trouvée » porte une agence, une abstention n'en porte pas.
  if p_raison is null
     or not ((p_raison in ('depot_une_agence', 'siret_secours') and p_agence_id is not null)
             or (p_raison in ('depot_plusieurs_agences', 'depot_sans_agence', 'agences_sans_ville', 'pas_de_depot_ni_siret', 'siret_plusieurs_villes', 'fournisseur_sans_agence')
                 and p_agence_id is null)) then
    return v_refus || jsonb_build_object('refus', 'raison_invalide');
  end if;
  -- La preuve : nulle, ou un objet borné aux clés connues (texte imprimé de 300 caractères au plus ; regle = 1, 2 ou 3).
  if p_preuve is not null and (jsonb_typeof(p_preuve) <> 'object' or octet_length(p_preuve::text) > 1200
       or exists (select 1 from jsonb_each(p_preuve) x
                   where x.key <> all (array['code_postal', 'ville', 'adresse', 'regle', 'siret'])
                      or (x.key = 'regle' and not (jsonb_typeof(x.value) = 'number' and x.value::text in ('1', '2', '3')))
                      or (x.key <> 'regle' and not (jsonb_typeof(x.value) = 'null' or (jsonb_typeof(x.value) = 'string' and char_length(x.value #>> '{}') <= 300))))) then
    return v_refus || jsonb_build_object('refus', 'preuve_invalide');
  end if;

  -- Le verrou de la facture (même clé que les cases de 104), puis son état (une facture d'un autre espace est invisible : introuvable).
  perform pg_advisory_xact_lock(hashtextextended('propositions_ia|' || coalesce(public.espace_courant(), '') || '|' || coalesce(p_facture_id::text, ''), 0));
  perform 1 from public.factures_identite i where i.id = p_facture_id for share;
  if not found then
    return v_refus || jsonb_build_object('refus', 'facture_introuvable');
  end if;
  v_statut := public.statut_facture_ia(p_facture_id);
  if v_statut = 'refusee' then
    return v_refus || jsonb_build_object('refus', 'facture_rejetee');
  end if;
  -- Une personne a déjà choisi l'agence : aujourd'hui, cela veut dire « la facture compte » (statut acceptee). Le logiciel n'y touche jamais.
  if v_statut = 'acceptee' then
    return v_refus || jsonb_build_object('refus', 'deja_choisie_par_une_personne');
  end if;

  v_four := public.fournisseur_facture_ia(p_facture_id);
  if p_agence_id is not null then
    -- Une agence fusionnée : sa cible (comme agenceEffective) ; la cible doit être active et du fournisseur de la facture.
    select coalesce(e.fusionne_dans, e.id) into v_agence from public.etablissements_fournisseur e where e.id = p_agence_id;
    if v_agence is null then
      return v_refus || jsonb_build_object('refus', 'agence_introuvable');
    end if;
    select * into v_ag from public.etablissements_fournisseur e where e.id = v_agence;
    if not found then
      return v_refus || jsonb_build_object('refus', 'agence_introuvable');
    end if;
    if not v_ag.actif or v_ag.fusionne_dans is not null then
      return v_refus || jsonb_build_object('refus', 'agence_inactive');
    end if;
    if v_four is null or v_ag.fournisseur_id <> v_four then
      return v_refus || jsonb_build_object('refus', 'agence_autre_fournisseur');
    end if;
  end if;

  -- Les cases attendues de la facture : posées ici si elles manquent (même porte que l'arrivée et le rattrapage, 104 ; seulement une facture « à traiter »).
  if not exists (select 1 from public.propositions_ia p where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = p_facture_id::text and p.case_code = 'agence') then
    perform public.assurer_cases_facture(p_facture_id, case when p_declencheur = 'rattrapage' then 'rattrapage' else 'arrivee' end);
  end if;
  select p.valeur_proposee, p.raison into v_der_valeur, v_der_raison from public.propositions_ia p
   where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = p_facture_id::text and p.case_code = 'agence'
   order by p.ordre desc limit 1;
  if not found then
    return v_refus || jsonb_build_object('refus', 'case_non_attendue');
  end if;
  -- Même valeur et même raison que la dernière proposition : rien de plus (aucun doublon à chaque passage ; une fiche ouverte n'est pas dérangée).
  if v_der_valeur is not distinct from v_agence::text and v_der_raison is not distinct from p_raison then
    return jsonb_build_object('ecrite', false, 'refus', 'meme_proposition', 'proposition_id', null, 'agence_id', v_agence);
  end if;

  -- Le réglage de l'IA du fournisseur pour la case agence (088), lu et rangé : la proposition est faite dans tous les modes (c'est une lecture, pas une décision).
  v_mode := coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = 'agence' and r.cible_type = 'fournisseur'
                        and r.cible_cle = v_four::text order by r.ordre desc limit 1), 'manuel');
  begin
    perform set_config('app.proposer_agence_ia', p_facture_id::text, true);
    insert into public.propositions_ia (module, case_code, objet_type, objet_cle, valeur_proposee, mode_lu, declencheur, pause_raison, raison, preuve)
    values ('achatsfactures', 'agence', 'facture', p_facture_id::text, v_agence::text, v_mode, p_declencheur, null, p_raison, p_preuve)
    returning id into v_id;
    perform set_config('app.proposer_agence_ia', '', true);
  exception when others then
    get stacked diagnostics v_etat = returned_sqlstate, v_detail = pg_exception_detail;
    perform set_config('app.proposer_agence_ia', '', true);
    -- Interblocage, annulation, délai dépassé, verrou indisponible : rendus tels quels (le passage suivant recommence) ; jamais avalés.
    if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;
    -- Un refus nommé de la base (proposition_figee, case_non_attendue… de 104) : rendu par son code, jamais l'erreur brute.
    if v_etat = 'P0001' and coalesce(v_detail, '') ~ '^[a-z_]{1,60}$' then
      return v_refus || jsonb_build_object('refus', v_detail);
    end if;
    raise;
  end;
  return jsonb_build_object('ecrite', true, 'refus', null, 'proposition_id', v_id, 'agence_id', v_agence);
end $$;
comment on function public.proposer_agence_facture(uuid, uuid, text, jsonb, text) is 'Range l''agence trouvée par le logiciel pour une facture « à traiter » (ou la raison de ne pas l''avoir remplie), avec ce qu''il a lu, dans propositions_ia (case agence). Robot des règles seulement. N''écrit ni l''agence de la facture ni une décision ; jamais sur une facture qui compte déjà ou rejetée. Une nouvelle ligne seulement si la valeur ou la raison change. Rend { ecrite, refus, proposition_id, agence_id }.';

-- ------------------------------------------------------------------ 6. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
do $$
declare f text;
begin
  foreach f in array array['creer_agence_avec_code_postal(text, text, text, text, text, text, text, uuid)', 'proposer_agence_facture(uuid, uuid, text, jsonb, text)',
                           'propositions_ia_raison_garde()'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
  end loop;
  -- La porte exécute la création et la proposition ; personne n'appelle la fonction de déclencheur.
  grant execute on function public.creer_agence_avec_code_postal(text, text, text, text, text, text, text, uuid) to porte;
  grant execute on function public.proposer_agence_facture(uuid, uuid, text, jsonb, text) to porte;
  -- modifier_agence : les droits de 021, repris tels quels (create or replace les garde ; un rejeu de 007 les rend à indicateurs).
  revoke all on function public.modifier_agence(uuid, jsonb, text, uuid) from public, indicateurs;
  grant execute on function public.modifier_agence(uuid, jsonb, text, uuid) to porte, robot_reflets;
end $$;

-- ------------------------------------------------------------------ 7. Le mode d'emploi (les trois colonnes neuves), puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
select public.structure_fin();

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
-- Fin : chaque espace reçoit sa copie du registre et du mode d'emploi (050).
select public.preparer_espaces();
