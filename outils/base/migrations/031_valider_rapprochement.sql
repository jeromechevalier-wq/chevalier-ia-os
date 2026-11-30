-- 031 : valider_rapprochement ne ment plus et ne casse plus un groupe (Achats, Articles, PR A59 + A60 du 29/11/2026).
--
-- Un « groupe » = les articles fournisseurs dont le rapprochement VALIDÉ vise une même référence (articles_reference).
-- Une « suggestion » = un rapprochement proposé par l'IA (suggere_par_ia) que personne n'a encore validé (valide_le nul).
-- Même signature qu'en 005 (create or replace) : les droits posés par 007, 023 (fermer_voie_n8n / rouvrir_voie_n8n) et la place de la fonction
-- dans les listes de 023 ne changent pas.
--
-- Ce que change ce fichier dans valider_rapprochement :
--   1. A59 (1) : l'infobulle « proposé par l'IA » ne ment plus. Avant, une suggestion de l'IA validée vers une AUTRE référence que celle proposée
--      gardait suggere_par_ia = vrai. Maintenant suggere_par_ia n'est gardé que si la référence ne change pas ; sinon il passe à faux.
--   2. A59 (4) : plus de suggestion orpheline. Quand la validation fait quitter à un article son ancienne référence, et qu'il ne reste plus sur
--      cette référence qu'UNE seule suggestion (aucun autre rapprochement, validé ou suggéré), cette suggestion est archivée : l'écran ne la montrait
--      plus (une suggestion se montre en groupe de 2 au moins) et l'IA ne lui proposait plus rien. L'article redevient libre (catalogue_a_rapprocher).
--      Ce n'est PAS un refus : rien n'est écrit dans suggestions_refusees. Une ligne « archiver » au journal, signée par la personne qui valide.
--   3. A60 : un groupe validé ne tombe plus à 1 article. Valider vers une autre référence un article qui sort d'un groupe validé de EXACTEMENT 2
--      est refusé (code groupe_un_seul_article, comme dissocier_rapprochement en 029) et rien ne bouge. Restent permis : sortir un article d'un
--      groupe de 3 ou plus, sortir un article seul sur sa référence (« Seul »), revalider vers la même référence (nouveau coefficient).
--   Ensuite, l'ancienne référence se désactive si plus aucun rapprochement ne la vise (desactiver_reference_orpheline de 005, comme partout).
--
-- Verrous, même ordre que 029 : les références d'abord (l'ancienne et la nouvelle, dans l'ordre des identifiants), puis les rapprochements en cours
-- (celui de l'article et ceux de l'ancienne référence, dans l'ordre des articles). Si le rapprochement de l'article a changé entre la première
-- lecture et le verrou (validé ou suggéré ailleurs entre-temps), refus groupe_a_relire : l'écran relit la liste.
--
-- Limite connue : déplacer TOUT un groupe validé de 2 vers une autre référence, article par article, est refusé dès le premier (le groupe d'origine
-- tomberait à 1). Il faut d'abord défaire le groupe (defaire_groupe, 029), puis rapprocher les articles. L'écran ne propose pas ce déplacement
-- (deux groupes cochés : pas de bouton ; un groupe et des libres : seuls les libres sont envoyés).
-- Aucune table ni colonne nouvelle, aucune valeur nouvelle dans les listes fermées (« archiver » existe déjà) : le mode d'emploi (013) n'a rien
-- à apprendre. Aucune ligne d'un espace n'est réécrite par ce fichier.
-- Application sur la vraie base : avec le compte propriétaire des tables, en une transaction, APRÈS 029 (et 030). Rejouable (create or replace).
-- Tout rejeu des migrations va jusqu'à la DERNIÈRE.

do $$ begin perform set_config('app.utilisateur', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.desactiver_reference_orpheline(uuid, text, uuid)') is null
     or to_regprocedure('public.valider_rapprochement(uuid, uuid, numeric, text, uuid)') is null then
    raise exception '031 demande la migration 005';
  end if;
  if to_regprocedure('public.defaire_groupe(uuid, uuid[], text, uuid)') is null then
    raise exception '031 demande la migration 029';
  end if;
end $$;

create or replace function public.valider_rapprochement(p_article_fournisseur_id uuid, p_article_reference_id uuid, p_coefficient numeric, p_qui text, p_qui_id uuid default null)
returns void language plpgsql
set search_path = public, pg_temp as $$
declare
  v_avant jsonb; v_r public.rapprochements_articles%rowtype; v_trouve boolean;
  v_ancienne uuid; v_existait boolean; v_autres_valides integer; v_s public.rapprochements_articles%rowtype; v_restants integer;
begin
  if char_length(btrim(coalesce(p_qui, ''))) = 0 then
    raise exception 'Validation : l''identité de la personne (qui) est obligatoire';
  end if;
  -- La référence actuelle de l'article (sans verrou), pour prendre les verrous des références AVANT ceux des rapprochements (ordre de 029).
  select r.article_reference_id into v_ancienne from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  v_existait := found;
  perform 1 from public.articles_reference a where a.id in (v_ancienne, p_article_reference_id) order by a.id for update;
  perform 1 from public.rapprochements_articles_tous r
   where r.archive_le is null and (r.article_fournisseur_id = p_article_fournisseur_id or (v_ancienne is not null and r.article_reference_id = v_ancienne))
   order by r.article_fournisseur_id for update;
  -- Relu sous verrou : si le rapprochement a changé entre-temps, ce que la personne a vu n'est plus vrai.
  select r.* into v_r from public.rapprochements_articles r where r.article_fournisseur_id = p_article_fournisseur_id;
  v_trouve := found;
  if v_trouve is distinct from v_existait or (v_trouve and v_r.article_reference_id is distinct from v_ancienne) then
    raise exception 'Validation : le rapprochement de cet article a changé entre-temps' using errcode = 'P0001', detail = 'groupe_a_relire';
  end if;
  v_avant := case when v_trouve then to_jsonb(v_r) else null end;
  -- A60 : sortir un article d'un groupe VALIDÉ de exactement 2 laisserait l'autre seul : refusé, comme dissocier_rapprochement (029).
  if v_trouve and v_r.valide_le is not null and v_ancienne is distinct from p_article_reference_id then
    select count(*)::int into v_autres_valides from public.rapprochements_articles r
     where r.article_reference_id = v_ancienne and r.valide_le is not null and r.article_fournisseur_id <> p_article_fournisseur_id;
    if v_autres_valides = 1 then
      raise exception 'Validation : il ne resterait qu''un seul article dans le groupe d''origine ; on défait tout le groupe à la place'
        using errcode = 'P0001', detail = 'groupe_un_seul_article';
    end if;
  end if;
  insert into public.rapprochements_articles_tous (article_fournisseur_id, article_reference_id, coefficient, valide_par, valide_le, suggere_par_ia)
  values (p_article_fournisseur_id, p_article_reference_id, p_coefficient, p_qui, now(), false)
  on conflict (espace_id, article_fournisseur_id) where archive_le is null do update
    set article_reference_id = excluded.article_reference_id,
        coefficient = excluded.coefficient,
        valide_par = excluded.valide_par,
        valide_le = excluded.valide_le,
        -- A59 (1) : la trace « l'idée venait de l'IA » n'est gardée que si la personne a validé la MÊME référence que celle proposée.
        suggere_par_ia = case when rapprochements_articles_tous.article_reference_id = excluded.article_reference_id
                              then rapprochements_articles_tous.suggere_par_ia else false end;
  perform public.journaliser_modification('rapprochements_articles', p_article_fournisseur_id, 'validation', p_qui, p_qui_id, v_avant,
    jsonb_build_object('article_reference_id', p_article_reference_id, 'coefficient', p_coefficient));
  if v_ancienne is not null and v_ancienne is distinct from p_article_reference_id then
    -- A59 (4) : une suggestion restée SEULE sur l'ancienne référence est archivée (pas un refus) ; son article redevient libre.
    select count(*)::int into v_restants from public.rapprochements_articles r where r.article_reference_id = v_ancienne;
    if v_restants = 1 then
      select r.* into v_s from public.rapprochements_articles r where r.article_reference_id = v_ancienne and r.valide_le is null;
      if found then
        update public.rapprochements_articles_tous set archive_le = now() where article_fournisseur_id = v_s.article_fournisseur_id and archive_le is null;
        perform public.journaliser_modification('rapprochements_articles', v_s.article_fournisseur_id, 'archiver', p_qui, p_qui_id, to_jsonb(v_s),
          jsonb_build_object('motif', 'suggestion restée seule : l''autre article a été validé ailleurs', 'article_valide_ailleurs', p_article_fournisseur_id));
      end if;
    end if;
    perform public.desactiver_reference_orpheline(v_ancienne, p_qui, p_qui_id);
  end if;
end $$;

do $$ begin perform set_config('app.utilisateur', '', false); end $$;
