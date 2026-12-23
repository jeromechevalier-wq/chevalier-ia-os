-- 178 : L'ÉTOILE D'UN LIEN SE RÈGLE LÀ OÙ L'ON CHOISIT (fiche d'une facture : cases « Agence » et « Chantiers »). Décisions du propriétaire du 23/12/2026 ; suite de 177.
-- PAS ENCORE INSTALLÉE. À installer APRÈS 177 (garde en tête) : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages
-- avant et après (nombre de lignes de noms_chantiers_lus et de choix_ia_verdicts inchangé). Le code marche sans elle (la fiche garde alors le réglage par fournisseur). Rejouable.
-- Modifie des données existantes : NON (deux colonnes ajoutées, vides). Aucune fonction « security definer ».
--
-- UNE étoile par lien, PARTAGÉE par tout l'espace (pas un réglage par personne) : tout compte de l'espace peut la changer à l'écran, et le changement vaut pour tous. Départ : « manuel ».
--
-- CE QUI CHANGE :
--   1. « auto » est accepté sur un lien, seulement par le geste d'une personne (« Oui » à la question, ou le menu). Un lien ne passe JAMAIS en « auto » tout seul, son choix ne change jamais seul.
--   2. LE MOTEUR (valider_choix_auto) : sur les factures ARRIVÉES APRÈS ce geste (auto_depuis), il pose le choix du lien sans clic. Appelé par la routine de lecture (toutes les 2 minutes), voie
--      et personne « robot:regles » seulement. Une case est remplie seulement si PERSONNE ne l'a jamais touchée (un choix, un retrait, un « À choisir », une décision d'avant), si la facture
--      n'est ni rejetée ni archivée, et si le choix est encore proposable (agence active, chantier en service, texte pas ambigu). Trace : journal de la
--      facture et ligne de réponse, au nom de « robot:regles ». Défaire = les gestes ordinaires ; le moteur n'y revient jamais.
--      Il n'apprend rien et ne compte pas dans la suite de validations. Il ne VALIDE PAS LA FACTURE : la faire compter reste le geste d'une personne (145), et avec « plus de
--      validation » allumé, un chantier n'est posé qu'une fois la facture comptée (assignations_ouvertes), comme pour une personne.
--   3. LA SUITE de validations (validations_de_suite) : les endroits validés depuis le dernier « autre choix » de ce lien. À 3, l'écran demande « Toujours automatiquement ? » (le seuil est à
--      l'écran). Dire « je valide moi-même » (« Non », ou le menu de l'étoile) remet la suite à zéro (suite_depuis) : la question ne revient qu'après 3 nouvelles validations.
--   4. v_liens_ia_facture : pour UNE facture, chaque texte lu, son lien, son étoile et sa suite. 
--      Le réglage par fournisseur (088) ne compte plus pour les cases « chantier » et « agence » (décision du propriétaire du 23/12/2026) : un fournisseur « sans IA » repasse en « manuel »
--      comme tout le monde. Ses lignes restent (historique), aucune n'est modifiée. ATTENTION : chez lui, les propositions reviennent. À compter avant : scripts/178-comptage.sql.
--   5. Le cadenas des réponses (100) accepte la voie du moteur, pour un chantier sur un bon ou sur toute la facture, rien d'autre. `origine` reste « personne » (une réponse posée à l'endroit,
--      que toutes les vues lisent) ; c'est cree_par = « robot:regles » qui dit que l'automatique l'a posée.
--
-- APRÈS UN REJEU DE 100 : REJOUER 178 (sinon le moteur ne pose plus aucun chantier ; rien d'autre ne casse).
-- APRÈS TOUT REJEU DE 177 (donc aussi de 007, 136 ou 158) : REJOUER 178 DANS LA MÊME TRANSACTION. Retour arrière : scripts/178-revenir.sql, AVANT celui de 177.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regclass('public.choix_ia_verdicts') is null or to_regprocedure('public.regler_mode_choix_ia(uuid, text, text)') is null or to_regprocedure('public.texte_agence_lu(uuid)') is null
     or to_regprocedure('public.assignations_ouvertes(uuid)') is null or to_regprocedure('public.affectations_achats_garde()') is null then
    raise exception '178 demande les migrations 100, 145 et 177';
  end if;
end $$;

-- ------------------------------------------------------------------ 1. La suite de validations
alter table public.noms_chantiers_lus add column if not exists suite_depuis bigint not null default 0;
comment on column public.noms_chantiers_lus.suite_depuis is 'Les validations d''avant ce numéro d''ordre (choix_ia_verdicts.ordre) ne comptent plus dans la suite : une personne a dit « je valide moi-même ».';
comment on column public.noms_chantiers_lus.mode_ia is 'L''étoile du lien : manuel (une personne valide la proposition, le départ), sans_ia (ce texte ne fait rien proposer), auto (le choix est posé sans clic sur les factures arrivées ensuite). Une seule étoile pour tout l''espace.';
alter table public.noms_chantiers_lus add column if not exists auto_depuis timestamptz;
comment on column public.noms_chantiers_lus.auto_depuis is 'Quand une personne a mis l''étoile en automatique : seules les factures arrivées ensuite sont remplies sans clic. Vide si l''étoile n''est pas automatique.';

create or replace function public.validations_de_suite(p_lien_id uuid) returns integer
language sql   -- volatile (défaut), comme 136
set search_path = public, pg_temp as $$
  with d as (select distinct on (v.facture_id, v.endroit) v.verdict, v.ordre from public.choix_ia_verdicts v where v.lien_id = p_lien_id order by v.facture_id, v.endroit, v.ordre desc)
  select count(*)::integer from d
   where d.verdict = 'valide' and d.ordre > greatest(coalesce((select n.suite_depuis from public.noms_chantiers_lus n where n.id = p_lien_id), 0),
                                                      coalesce((select max(x.ordre) from d x where x.verdict = 'autre'), 0))
$$;

-- ------------------------------------------------------------------ 2. L'étoile d'un lien (corps de 177 ; changements marqués « 178 »)
create or replace function public.regler_mode_choix_ia(p_id uuid, p_mode text, p_mode_vu text) returns uuid
language plpgsql
set search_path = public, pg_temp as $$
declare v_mode text;
begin
  if not public.geste_d_une_personne() then
    raise exception 'Le réglage d''un lien se change par une personne, à l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if p_mode is null or p_mode not in ('auto', 'manuel', 'sans_ia') then
    raise exception 'Réglage inconnu' using errcode = 'P0001', detail = 'mode_invalide';
  end if;
  select n.mode_ia into v_mode from public.noms_chantiers_lus n where n.id = p_id and n.archive_le is null for update;
  if not found then
    raise exception 'Lien introuvable' using errcode = 'P0001', detail = 'nom_introuvable';
  end if;
  if v_mode is distinct from p_mode_vu then
    raise exception 'Ce réglage vient de changer' using errcode = 'P0001', detail = 'a_change';
  end if;
  if v_mode <> p_mode or p_mode = 'manuel' then   -- 178 : redire « je valide moi-même » (« Non » à la question) remet la suite à zéro
    perform set_config('app.noms_chantiers_lus_porte', '1', true);
    update public.noms_chantiers_lus set mode_ia = p_mode, auto_depuis = case when p_mode = 'auto' then now() end,
           suite_depuis = case when p_mode = 'manuel' then coalesce((select max(v.ordre) from public.choix_ia_verdicts v where v.lien_id = p_id), 0) else suite_depuis end
     where id = p_id;
    perform set_config('app.noms_chantiers_lus_porte', '', true);
  end if;
  return p_id;
end $$;

-- ------------------------------------------------------------------ 3. Le moteur : valider sans clic
-- 3.0 Le réglage par fournisseur ne parle plus pour ces deux cases (corps de 177 ; une condition « 178 »).
create or replace function public.case_sans_ia(p_case text, p_fournisseur_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select p_case not in ('chantier', 'agence') and /* 178 */ coalesce((select r.mode from public.reglages_ia r where r.module = 'achatsfactures' and r.case_code = p_case and r.cible_type = 'fournisseur'
                      and r.cible_cle = p_fournisseur_id::text order by r.ordre desc limit 1), 'manuel') = 'sans_ia'
$$;

-- 3.1 Le cadenas des réponses (corps de 100 mot pour mot ; ajouts marqués « 178 »).
create or replace function public.affectations_achats_garde() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_qui text := public.utilisateur_courant();
  -- Un rôle de robot : le rôle lui-même, ou un compte qui en hérite les droits (même règle que 093 ; le compte propriétaire n'en est pas un).
  v_robot boolean := current_user::text = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                     or (not coalesce((select r.rolsuper from pg_roles r where r.rolname = current_user), false)
                         and exists (select 1 from pg_roles r where r.rolname = any (array['robot_reflets', 'indicateurs', 'robot_lecture', 'robot_courrier'])
                                                               and pg_has_role(current_user, r.oid, 'USAGE')));
  v_fonction boolean := coalesce(current_setting('app.affectation_fonction', true), '') = '1' and not v_robot;
  v_miroir boolean := coalesce(current_setting('app.affectation_miroir', true), '') = 'oui' and not v_robot;
  v_auto boolean := coalesce(current_setting('app.choix_auto', true), '') = '1' and not v_robot and v_qui = 'robot:regles' and coalesce(public.par_ou_courant(), '') = 'robot:regles';   -- 178
begin
  if tg_op <> 'INSERT' then
    raise exception 'affectations_achats : une réponse posée ne se modifie jamais (on en ajoute une nouvelle ; l''effacement est refusé par le socle)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  -- 178 : le moteur (valider_choix_auto) : un chantier, sur un bon ou toute la facture, jamais autre chose.
  if v_auto then
    if new.question <> 'ou' or new.niveau not in ('bon', 'facture') or new.reponse <> 'chantier' or new.origine <> 'personne' then
      raise exception 'affectations_achats : l''automatique ne pose qu''un chantier, sur un bon ou sur toute la facture' using errcode = 'P0001', detail = 'affectation_hors_fonction';
    end if;
    return new;
  end if;
  if not (v_fonction or v_miroir) or not public.est_personne_valide(v_qui) then
    raise exception 'affectations_achats : une facture s''affecte par la fiche de la facture (jamais par une écriture directe)' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  if v_fonction and (new.origine <> 'personne' or coalesce(public.par_ou_courant(), '') not in ('ecran', 'assistant', 'assistant:claude', 'assistant:chatgpt')) then
    raise exception 'affectations_achats : une personne affecte par l''écran ou par son assistant' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  if v_miroir and not v_fonction and new.origine <> 'cadre_chantier' then
    raise exception 'affectations_achats : le miroir du cadre « Chantier » n''écrit que sa copie' using errcode = 'P0001', detail = 'affectation_hors_fonction';
  end if;
  return new;
end $$;

-- 3.2 L'agence qu'une personne remplace avait-elle été posée par l'automatique ? (dernier geste du journal sur l'agence de cette facture, avant celui en cours)
create or replace function public.agence_posee_en_auto(p_facture_id uuid, p_agence_id uuid) returns boolean
language sql
set search_path = public, pg_temp as $$
  select p_agence_id is not null and coalesce((select j.qui = 'robot:regles' and j.apres ->> 'etablissement_id' = p_agence_id::text from public.journal_modifications j
    where j.table_nom = 'factures' and j.enregistrement_id = p_facture_id and j.action = 'modification' and j.apres ->> 'quoi' in ('agence choisie', 'agence retirée', 'changement d''agence')
    order by j.id desc limit 1), false)
$$;
-- (corps de 177 mot pour mot ; un ajout marqué « 178 »)
create or replace function public.choix_ia_agence_posee() returns trigger
language plpgsql
set search_path = public, pg_temp as $$
declare
  v_dit text := coalesce(current_setting('app.agence_proposee', true), '');   -- ce que l'écran proposait : un identifiant, « aucune », ou vide (pas dit)
  v_p record; v_four uuid; v_lien uuid; v_voulue uuid; v_gardee boolean;
begin
  if not has_function_privilege('public.geste_d_une_personne()', 'execute') then return null; end if;   -- un rôle de robot : rien à retenir
  if not public.geste_d_une_personne() then return null; end if;
  select * into v_p from public.proposition_agence_lue(new.id);
  if not found then return null; end if;
  v_four := public.fournisseur_lu_facture(new.id);
  v_voulue := public.agence_effective(new.etablissement_id);
  -- Un lien existe : on compte, on n'y touche JAMAIS.
  if v_p.lien_id is not null then
    perform public.noter_verdict_choix(v_p.lien_id, new.id, 'facture',
      case when new.etablissement_id is null then 'aucun' when v_voulue = v_p.lien_agence_id then 'valide' else 'autre' end,
      -- Était-il proposé ? L'écran le dit ; sinon : la facture n'avait pas d'agence, le lien en proposait une, et l'IA n'est pas éteinte pour cette case.
      case when public.agence_posee_en_auto(new.id, old.etablissement_id) then true   -- 178 : l'automatique avait posé le choix du lien, la personne en change : « autre choix »
           when v_dit <> '' then v_dit = v_p.agence_id::text
           else old.etablissement_id is null and v_p.agence_id is not null and not public.case_sans_ia('agence', v_four) end);
    return null;
  end if;
  -- Aucun lien : ce choix en crée un, vers une agence du fournisseur de la facture.
  if v_voulue is null or v_four is null or not exists (select 1 from public.etablissements_fournisseur e where e.id = v_voulue and e.fournisseur_id = v_four) then return null; end if;
  v_gardee := v_dit not in ('', 'aucune') and public.agence_effective(case when v_dit not in ('', 'aucune') then v_dit::uuid end) is not distinct from v_voulue;
  v_lien := public.retenir_choix_ia('agence', v_p.texte_lu, v_four, v_voulue);
  if v_lien is not null then perform public.noter_verdict_choix(v_lien, new.id, 'facture', case when v_gardee then 'valide' else 'appris' end, true); end if;
  return null;
end $$;

-- 3.3 UNE facture. Rend le nombre de cases remplies. Verrou de la fiche d'abord (le même que les gestes d'une personne), puis tout est relu : une personne qui choisit au même moment gagne.
create or replace function public.valider_choix_auto_facture(p_facture_id uuid) returns integer
language plpgsql
set search_path = public, pg_temp as $$
declare v_i record; v_statut text; v_p record; v_n record; v_four uuid; v_ag uuid; v_x record; v_lignes uuid[]; v_ordre bigint; v_id uuid; v_nb integer := 0;
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select i.id, i.etablissement_id, i.chantier_id, i.archive_le, i.cree_le into v_i from public.factures_identite i where i.id = p_facture_id for update skip locked;
  if not found or v_i.archive_le is not null then return 0; end if;
  v_statut := public.statut_de_facture(p_facture_id)::text;
  if v_statut not in ('a_valider', 'acceptee') then return 0; end if;

  -- L'AGENCE : case vide, jamais touchée (ni choix ni retrait au journal, ni décision « agence validée » d'avant une réouverture).
  if v_statut = 'a_valider' and v_i.etablissement_id is null
     and not exists (select 1 from public.factures_decisions d where d.facture_id = p_facture_id and d.decision in ('accepter', 'rouverte'))
     and not exists (select 1 from public.journal_modifications j where j.table_nom = 'factures' and j.enregistrement_id = p_facture_id and j.action = 'modification'
                        and j.apres ->> 'quoi' in ('agence choisie', 'agence retirée', 'changement d''agence')) then
    v_four := public.fournisseur_lu_facture(p_facture_id);
    select * into v_p from public.proposition_agence_lue(p_facture_id);
    if found and v_p.agence_id is not null and v_four is not null then
      select e.id into v_ag from public.etablissements_fournisseur e where e.id = v_p.agence_id and e.fournisseur_id = v_four and e.actif for share;
      if found and exists (select 1 from public.noms_chantiers_lus n where n.id = v_p.lien_id and n.archive_le is null and n.mode_ia = 'auto' and n.auto_depuis <= v_i.cree_le) then
        update public.factures_identite set etablissement_id = v_ag where id = p_facture_id;
        perform public.journaliser_modification('factures', p_facture_id, 'modification', 'robot:regles', null,
          jsonb_build_object('etablissement_id', null, 'agence', null),
          jsonb_build_object('quoi', 'agence choisie', 'etablissement_id', v_ag, 'agence', public.libelle_agence_journal(v_ag), 'automatique', true, 'texte_lu', v_p.texte_lu, 'lien_id', v_p.lien_id));
        v_nb := v_nb + 1;
      end if;
    end if;
  end if;

  -- LES CHANTIERS : rien de choisi pour toute la facture (réponse, « À choisir » compris, ou chantier relié), jamais rouverte.
  if v_i.chantier_id is not null or not public.assignations_ouvertes(p_facture_id)
     or exists (select 1 from public.factures_decisions d where d.facture_id = p_facture_id and d.decision = 'rouverte')
     or exists (select 1 from public.affectations_achats a where a.facture_id = p_facture_id and a.question = 'ou' and a.niveau = 'facture') then
    return v_nb;
  end if;
  v_four := public.fournisseur_facture_ia(p_facture_id);
  if v_four is null then return v_nb; end if;
  for v_x in
    select b.numero::text as numero, b.chantier_lu from public.bons_chantiers_lus(p_facture_id) b
    union all
    select null::text, t.chantier_lu from public.nom_chantier_lu_facture(p_facture_id) t where t.endroit = 'tete'
  loop
    -- Un bon ou une ligne qui a déjà eu sa réponse, même remise « Comme au-dessus » : on n'y touche plus. Le nom lu en tête : aucune réponse nulle part.
    v_lignes := null;
    if v_x.numero is null then
      continue when exists (select 1 from public.affectations_achats a where a.facture_id = p_facture_id and a.question = 'ou');
    else
      select array_agg(l.id order by l."position") into v_lignes from public.lignes_facture_detail l
       where l.facture_id = p_facture_id and not l.ajoutee_a_la_main
         and (select b.numero from public.bons_de_facture(p_facture_id) b where l."position" between b.premiere_ligne and b.derniere_ligne order by b.rang limit 1) = v_x.numero;
      continue when v_lignes is null or char_length(v_x.numero) > 80 or v_x.numero <> btrim(v_x.numero)
        or exists (select 1 from public.affectations_achats a where a.facture_id = p_facture_id and a.question = 'ou'
                      and ((a.niveau = 'bon' and a.bon_numero = v_x.numero) or (a.niveau = 'ligne' and a.ligne_id = any (v_lignes))));
    end if;
    select * into v_p from public.proposition_chantier_lu(v_x.chantier_lu, v_four);
    continue when v_p.chantier_id is null;
    select n.id into v_n from public.noms_chantiers_lus n
     where n.case_code = 'chantier' and n.cle = v_p.cle and n.fournisseur_id = v_four and n.archive_le is null and n.mode_ia = 'auto' and n.auto_depuis <= v_i.cree_le and n.chantier_id = v_p.chantier_id;
    continue when not found;
    perform 1 from public.chantiers c where c.id = v_p.chantier_id and not c.archive and c.statut::text in ('en_preparation', 'en_cours') for share;
    continue when not found;
    perform set_config('app.choix_auto', '1', true);
    insert into public.affectations_achats (facture_id, question, niveau, bon_numero, lignes_du_bon, reponse, chantier_id, origine)
    values (p_facture_id, 'ou', case when v_x.numero is null then 'facture' else 'bon' end, v_x.numero, v_lignes, 'chantier', v_p.chantier_id, 'personne')
    returning id, ordre into v_id, v_ordre;
    perform set_config('app.choix_auto', '', true);
    perform public.journaliser_modification('factures', p_facture_id, 'modification', 'robot:regles', null,
      jsonb_build_object('question', 'ou', 'niveau', case when v_x.numero is null then 'facture' else 'bon' end, 'bon_numero', v_x.numero, 'reponse', null, 'chantier_id', null),
      jsonb_build_object('question', 'ou', 'niveau', case when v_x.numero is null then 'facture' else 'bon' end, 'bon_numero', v_x.numero, 'reponse', 'chantier', 'chantier_id', v_p.chantier_id,
                         'id', v_id, 'automatique', true, 'texte_lu', v_x.chantier_lu, 'lien_id', v_n.id));
    v_nb := v_nb + 1;
  end loop;
  return v_nb;
end $$;

-- 3.4 La passe de la routine : les factures des 60 derniers jours arrivées depuis qu'une étoile de leur fournisseur est automatique et qui ont encore une case vide, les plus récentes d'abord.
-- Rend { cases, factures, erreurs }. Une facture en erreur est passée (rien n'est écrit pour elle), les autres continuent. Aucune étoile automatique : aucune facture lue.
create or replace function public.valider_choix_auto(p_max integer default 100) returns jsonb
language plpgsql
set search_path = public, pg_temp as $$
declare v_depuis timestamptz; v_f uuid; v_nb integer; v_cases integer := 0; v_factures integer := 0; v_erreurs integer := 0; v_etat text;
begin
  if public.par_ou_courant() is distinct from 'robot:regles' or public.utilisateur_courant() is distinct from 'robot:regles' then
    raise exception 'La validation automatique est réservée au robot des règles' using errcode = 'P0001', detail = 'voie_refusee';
  end if;
  select min(n.auto_depuis) into v_depuis from public.noms_chantiers_lus n where n.mode_ia = 'auto' and n.archive_le is null;
  if v_depuis is null then return jsonb_build_object('cases', 0, 'factures', 0, 'erreurs', 0); end if;
  for v_f in
    select i.id
      from (select i0.id, i0.cree_le, i0.etablissement_id, i0.chantier_id, public.statut_de_facture(i0.id)::text as statut,
                   array[public.fournisseur_lu_facture(i0.id), public.fournisseur_facture_ia(i0.id)] as fours
              from public.factures_identite i0
             where i0.archive_le is null and i0.cree_le >= greatest(v_depuis, now() - interval '60 days') and (i0.etablissement_id is null or i0.chantier_id is null) offset 0) i
     where i.statut in ('a_valider', 'acceptee')
       and exists (select 1 from public.noms_chantiers_lus n where n.mode_ia = 'auto' and n.archive_le is null and n.auto_depuis <= i.cree_le and n.fournisseur_id = any (i.fours)
                      and case n.case_code when 'agence' then i.etablissement_id is null and i.statut = 'a_valider'
                          else i.chantier_id is null and not exists (select 1 from public.affectations_achats a where a.facture_id = i.id and a.question = 'ou' and a.niveau = 'facture')
                               and (exists (select 1 from public.bons_chantiers_lus(i.id) b where b.chantier_lu is not null
                                               and not exists (select 1 from public.affectations_achats a where a.facture_id = i.id and a.question = 'ou' and a.niveau = 'bon' and a.bon_numero = b.numero::text))
                                    or exists (select 1 from public.nom_chantier_lu_facture(i.id) t where t.endroit = 'tete')) end)
     order by i.cree_le desc, i.id limit greatest(1, least(coalesce(p_max, 100), 500))
  loop
    begin
      v_nb := public.valider_choix_auto_facture(v_f);
      if v_nb > 0 then v_cases := v_cases + v_nb; v_factures := v_factures + 1; end if;
    exception when others then
      get stacked diagnostics v_etat = returned_sqlstate;
      if v_etat in ('40001', '40P01', '57014', '55P03', '25P02') then raise; end if;   -- rendus tels quels : le passage suivant recommence
      v_erreurs := v_erreurs + 1;
    end;
    perform set_config('app.choix_auto', '', true);
  end loop;
  return jsonb_build_object('cases', v_cases, 'factures', v_factures, 'erreurs', v_erreurs);
end $$;

-- ------------------------------------------------------------------ 4. Les liens d'UNE facture
-- Une ligne par texte lu : l'agence (endroit « facture »), le nom de chantier lu en tête (« facture »), et celui de chaque bon (« bon:<numéro> »). lien_id vide : ce texte n'a pas encore de
-- lien. retenable : un choix fait ici peut créer un lien (fournisseur reconnu ; « Dépôt … » n'est pas un chantier). Mêmes textes et même fournisseur que les déclencheurs de 177.
create or replace view public.v_liens_ia_facture with (security_invoker = true) as
select i.espace_id, i.id as facture_id, t.case_code, t.endroit, t.texte_lu, n.id as lien_id, coalesce(n.chantier_id, n.agence_id) as choix_id, n.mode_ia,
       case when n.id is null then 0 else public.validations_de_suite(n.id) end as validations_de_suite,
       coalesce(t.fournisseur_id is not null and t.cle is not null and not (t.case_code = 'chantier' and public.nom_chantier_est_depot(t.cle)), false) as retenable
  from public.factures_identite i
 cross join lateral (
    select 'agence'::text as case_code, 'facture'::text as endroit, a.texte as texte_lu, 'agence:' || public.norme_nom_chantier(a.texte) as cle, public.fournisseur_lu_facture(i.id) as fournisseur_id
      from public.texte_agence_lu(i.id) a
    union all
    select 'chantier', c.endroit, c.chantier_lu, public.norme_nom_chantier(c.chantier_lu), f.fournisseur_id
      from (select public.fournisseur_facture_ia(i.id) as fournisseur_id offset 0) f
     cross join lateral (select 'bon:' || b.numero as endroit, b.chantier_lu from public.bons_chantiers_lus(i.id) b
                         union all select 'facture', x.chantier_lu from public.nom_chantier_lu_facture(i.id) x where x.endroit = 'tete') c
 ) t
  left join public.noms_chantiers_lus n on n.case_code = t.case_code and n.cle = t.cle and n.fournisseur_id = t.fournisseur_id and n.archive_le is null;
comment on view public.v_liens_ia_facture is 'Pour une facture : chaque texte lu (agence, chantier en tête, chantier d''un bon), le lien retenu, son étoile et le nombre de validations de suite. À lire pour UNE facture.';

-- ------------------------------------------------------------------ 5. Les droits (à CHAQUE passage)
revoke all on public.v_liens_ia_facture from public, porte, robot_reflets, indicateurs, robot_courrier, robot_lecture;
grant select on public.v_liens_ia_facture to porte;
grant update (suite_depuis, auto_depuis) on public.noms_chantiers_lus to porte;
do $$
declare f text;
begin
  foreach f in array array['validations_de_suite(uuid)', 'regler_mode_choix_ia(uuid, text, text)', 'case_sans_ia(text, uuid)', 'agence_posee_en_auto(uuid, uuid)', 'valider_choix_auto_facture(uuid)', 'valider_choix_auto(integer)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets, robot_courrier, robot_lecture', f);
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;

-- ------------------------------------------------------------------ 6. Mode d'emploi, puis la copie dans chaque espace (050)
select public.structure_debut();
select public.remplir_mode_emploi();
insert into public.mode_emploi_champs (objet, champ, categorie, modifiable, phrase_cadenas, ecrit_a_la_main) values
  ('noms_chantiers_lus', 'suite_depuis', 'saisi', 'non', 'Écrit tout seul quand une personne choisit « je valide moi-même ».', true),
  ('noms_chantiers_lus', 'auto_depuis', 'saisi', 'non', 'Écrit tout seul quand une personne met l''étoile en automatique.', true),
  ('noms_chantiers_lus', 'mode_ia', 'saisi', 'non', 'L''étoile d''un lien se change sur la fiche d''une facture ou dans Réglages › Achats.', true)
on conflict (espace_id, objet, champ) do update set categorie = excluded.categorie, modifiable = excluded.modifiable, phrase_cadenas = excluded.phrase_cadenas, ecrit_a_la_main = true;
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
