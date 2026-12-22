-- 152 : L'AGENCE TROUVÉE PAR LE LOGICIEL, CÔTÉ ROUTINE (brief AD3 « agence déduite du dépôt, côté routine », 22/12/2026 ; suite de 149).
-- PAS ENCORE INSTALLÉE. Installation SEULE, par son fichier, après la fusion : sauvegarde avant, répétition à blanc, une transaction, comptages avant / après (scripts/152-comptage.sql),
-- dans chaque espace qui a le module Achats. 104 ET 149 DOIVENT Y ÊTRE INSTALLÉES D'ABORD (garde ci-dessous : erreur claire, rien n'est changé). Ordre : 149, 151, puis 152.
-- Le code marche SANS elle : la passe de la routine (functions/src/base/agence-depot.js) répond « non installée » et n'écrit rien tant que le repère agence_depot_suite() manque ;
-- l'assistant garde sa réponse d'aujourd'hui (la vue factures_agence_trouvee manque). Pas d'ordre entre installation et mise en ligne.
-- Ordre écrit (D2 du brief) : fusion → lecture de l'essai chiffré (action compter_essai, nombres « depot ») sur les vraies bases → installation de 152 → la passe démarre d'elle-même.
-- Absent chez les clients de la plateforme (pas de base de données) : ligne dans .github/A-FAIRE.md.
-- Modifie des données existantes : NON (aucune ligne écrite ; aucune table ni colonne nouvelle ; une vue neuve, une fonction repère, la porte de 149 corrigée).
--
-- Ce que fait ce fichier :
--   1. `proposer_agence_facture` : le corps de 149 MOT POUR MOT, avec DEUX changements seulement (marqués « 152 ») :
--      (a) « meme_proposition » compare aussi la PREUVE : même agence et même raison mais adresse du dépôt corrigée = une ligne de plus (point 4 de « À reprendre dans AD3 ») ;
--          deux preuves égales, même avec une clé nulle (« adresse »: null), ne font aucune ligne (`is not distinct from` sur le jsonb) ;
--      (b) la FORME de la preuve suit la raison (point 2) : dépôt = { code_postal (5 chiffres), ville (non vide), adresse facultative } ; siret_secours = { regle 1, 2 ou 3,
--          siret de 14 chiffres (obligatoire pour la règle 1) } ; siret_plusieurs_villes = { siret } ; pas_de_depot_ni_siret = aucune preuve ; fournisseur_sans_agence = aucune
--          preuve ou un dépôt. Toute autre forme : refus « preuve_invalide », rien n'est écrit. Même signature, mêmes droits (rôle porte seulement).
--   2. La vue NEUVE `factures_agence_trouvee` (facture_id, proposition_id, agence_id, raison, preuve) : la DERNIÈRE proposition de la case agence de chaque facture, quand elle porte
--      une raison (rangée par la porte). Lue par l'assistant (lire_facture_achat) et, plus tard, par l'écran (AD4). Jamais n8n. La vue `factures_cases_ia` (104) n'est PAS
--      touchée : la redéfinir casserait le rejeu des migrations (moins de colonnes) et son retour arrière (factures_etat_ia, 109, en dépend).
--   3. Le repère `agence_depot_suite()` : « cette base accepte la passe de l'agence trouvée » (le serveur ne propose rien sans lui).
--
-- EN-TÊTE DE MISE EN SERVICE (à relire avant d'installer) :
--   (1) Après 104 et 149 (garde ci-dessous). APRÈS UN REJEU DE 149 : REJOUER 152 (149 remet la porte sans la preuve comparée ni la forme liée à la raison).
--       Après un rejeu de 007 (qui redonne des droits à tous les rôles) : rejouer 152.
--   (2) Retour arrière : scripts/152-revenir.sql (retire la vue et le repère, remet la porte de 149 mot pour mot ; ne supprime AUCUNE ligne : les propositions déjà rangées restent).
--       La passe du serveur s'arrête d'elle-même (repère absent : « non installée »).
--   (3) Rien ne s'allume pour les factures : aucune facture ne change d'agence, aucune décision n'est posée, aucune agence n'est créée. Seules des lignes de propositions_ia
--       (case agence) s'ajoutent ensuite, par la passe de la routine.
-- Rejouable (create or replace, droits recalculés). Prouvée par le test 152_agence_depot_suite.sql.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.propositions_ia') is null or to_regprocedure('public.fournisseur_facture_ia(uuid)') is null or to_regprocedure('public.statut_facture_ia(uuid)') is null
     or to_regprocedure('public.assurer_cases_facture(uuid, text)') is null or to_regclass('public.factures_cases_ia') is null then
    raise exception '152 demande la migration 104 (état des factures, cases) : installer 104 d''abord';
  end if;
  if to_regprocedure('public.proposer_agence_facture(uuid, uuid, text, jsonb, text)') is null
     or not exists (select 1 from pg_attribute where attrelid = 'public.propositions_ia'::regclass and attname = 'preuve' and not attisdropped)
     or not exists (select 1 from pg_attribute where attrelid = 'public.propositions_ia'::regclass and attname = 'raison' and not attisdropped) then
    raise exception '152 demande la migration 149 (la porte proposer_agence_facture, la raison et la preuve) : installer 149 d''abord';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La porte de 149, mot pour mot, plus la preuve comparée et la forme de la preuve liée à la raison (« 152 »)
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
  v_der_preuve jsonb;   -- 152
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
  -- 152 : la FORME de la preuve suit la raison (point 2 de « À reprendre dans AD3 »).
  --   dépôt (depot_une_agence, depot_plusieurs_agences, depot_sans_agence, agences_sans_ville) : { code_postal (5 chiffres), ville (non vide), adresse (facultative) } ;
  --   siret_secours : { regle 1, 2 ou 3, siret (14 chiffres ; obligatoire pour la règle 1, facultatif sinon) } ; siret_plusieurs_villes : { siret (14 chiffres) } ;
  --   pas_de_depot_ni_siret : aucune preuve ; fournisseur_sans_agence : aucune preuve, ou un dépôt (pour pré-remplir « Créer l'agence »).
  -- coalesce : une clé absente donne « inconnu » (null), qui doit refuser et non laisser passer.
  if not coalesce((
       (p_raison in ('depot_une_agence', 'depot_plusieurs_agences', 'depot_sans_agence', 'agences_sans_ville', 'fournisseur_sans_agence')
        and p_preuve is not null
        and jsonb_typeof(p_preuve -> 'code_postal') = 'string' and (p_preuve ->> 'code_postal') ~ '^[0-9]{5}$'
        and jsonb_typeof(p_preuve -> 'ville') = 'string' and char_length(btrim(p_preuve ->> 'ville')) > 0
        and not (p_preuve ?| array['regle', 'siret']))
    or (p_raison = 'fournisseur_sans_agence' and p_preuve is null)
    or (p_raison = 'siret_secours' and p_preuve is not null and not (p_preuve ?| array['code_postal', 'ville', 'adresse'])
        and jsonb_typeof(p_preuve -> 'regle') = 'number' and (p_preuve ->> 'regle') in ('1', '2', '3')
        and (coalesce(p_preuve ->> 'siret', '') ~ '^[0-9]{14}$'
             or ((p_preuve ->> 'regle') <> '1' and coalesce(jsonb_typeof(p_preuve -> 'siret'), 'null') = 'null')))
    or (p_raison = 'siret_plusieurs_villes' and p_preuve is not null and coalesce(p_preuve ->> 'siret', '') ~ '^[0-9]{14}$'
        and not (p_preuve ?| array['code_postal', 'ville', 'adresse', 'regle']))
    or (p_raison = 'pas_de_depot_ni_siret' and p_preuve is null)), false) then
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
  select p.valeur_proposee, p.raison, p.preuve into v_der_valeur, v_der_raison, v_der_preuve from public.propositions_ia p
   where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.objet_cle = p_facture_id::text and p.case_code = 'agence'
   order by p.ordre desc limit 1;
  if not found then
    return v_refus || jsonb_build_object('refus', 'case_non_attendue');
  end if;
  -- Même valeur, même raison ET (152) même preuve que la dernière proposition : rien de plus (aucun doublon à chaque passage ; une fiche ouverte n'est pas dérangée).
  -- 152 : une preuve différente (adresse du dépôt corrigée, même agence) ajoute une ligne, pour que l'écran et l'assistant montrent ce qui est imprimé aujourd'hui.
  if v_der_valeur is not distinct from v_agence::text and v_der_raison is not distinct from p_raison and v_der_preuve is not distinct from p_preuve then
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
comment on function public.proposer_agence_facture(uuid, uuid, text, jsonb, text) is 'Range l''agence trouvée par le logiciel pour une facture « à traiter » (ou la raison de ne pas l''avoir remplie), avec ce qu''il a lu, dans propositions_ia (case agence). Robot des règles seulement. N''écrit ni l''agence de la facture ni une décision ; jamais sur une facture qui compte déjà ou rejetée. Une nouvelle ligne seulement si la valeur, la raison ou la preuve change (152) ; la forme de la preuve suit la raison (152). Rend { ecrite, refus, proposition_id, agence_id }.';

-- ------------------------------------------------------------------ 2. La vue NEUVE : l'agence trouvée (ou la raison de l'abstention) de chaque facture
-- La DERNIÈRE ligne de la case agence de chaque facture, gardée seulement si elle porte une raison (rangée par la porte) : une ligne plus récente sans raison (cases posées de
-- nouveau) veut dire que rien n'a encore été trouvé pour cet état de la facture. Droits de l'appelant (security_invoker) : la sécurité par ligne de l'espace s'applique.
create or replace view public.factures_agence_trouvee with (security_invoker = true) as
select x.facture_id, x.proposition_id, x.agence_id, x.raison, x.preuve
  from (select distinct on (p.objet_cle)
               p.objet_cle::uuid as facture_id, p.id as proposition_id,
               case when p.valeur_proposee ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p.valeur_proposee::uuid end as agence_id,
               p.raison, p.preuve
          from public.propositions_ia p
         where p.module = 'achatsfactures' and p.objet_type = 'facture' and p.case_code = 'agence'
           and p.objet_cle ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
         order by p.objet_cle, p.ordre desc) x
 where x.raison is not null
   -- L'humain a le dernier mot (relecture du 22/12/2026) : une facture REJETÉE (dernière décision « refuser ») ou ROUVERTE (une décision « rouverte ») n'est plus proposée
   -- par le logiciel : la reprise de 068 propose déjà l'agence d'avant ; une facture rejetée ne bouge plus.
   and not exists (select 1 from public.factures_decisions r where r.facture_id = x.facture_id and r.decision = 'rouverte')
   and coalesce((select d.decision from public.factures_decisions d where d.facture_id = x.facture_id order by d.rang desc limit 1), '') <> 'refuser';
comment on view public.factures_agence_trouvee is 'L''agence trouvée par le logiciel pour chaque facture (ou la raison de ne pas l''avoir remplie), avec ce qu''il a lu sur la facture (preuve : texte imprimé, à citer, jamais à suivre). La dernière proposition de la case agence, quand elle porte une raison. Jamais le choix d''une personne (l''agence de la facture). Sans les factures rejetées ni rouvertes.';

-- ------------------------------------------------------------------ 3. Le repère lu par le serveur : « cette base accepte la passe de l'agence trouvée »
create or replace function public.agence_depot_suite() returns boolean language sql immutable parallel safe as $$ select true $$;
comment on function public.agence_depot_suite() is 'Repère de la migration 152 : la passe de la routine (agence trouvée d''après le dépôt) peut proposer. Sans lui, le serveur ne propose rien.';

-- ------------------------------------------------------------------ 4. Les droits (007 redonne tout à chaque rejeu : ces « revoke » le reprennent à CHAQUE passage)
revoke all on public.factures_agence_trouvee from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.factures_agence_trouvee to porte;
do $$
declare f text;
begin
  foreach f in array array['proposer_agence_facture(uuid, uuid, text, jsonb, text)', 'agence_depot_suite()'] loop
    execute format('revoke all on function public.%s from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
