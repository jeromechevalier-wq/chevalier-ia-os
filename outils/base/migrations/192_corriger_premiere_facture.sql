-- 192 : SE CORRIGER SUR LA PREMIÈRE FACTURE remplace le lien « toute la facture » du fournisseur (décision du propriétaire, 24/12/2026).
-- PAS ENCORE INSTALLÉE ; après 186 (garde en tête). APRÈS UN REJEU DE 181 OU DE 186 : REJOUER 192 DANS LA MÊME TRANSACTION. Rejouable. Aucune ligne existante modifiée. Aucun appel à une IA.
-- À installer : sauvegarde, répétition à blanc, UNE transaction (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptages avant et après (carnet_comptes,
-- carnet_comptes_verdicts, comptes_factures inchangées).
--
-- LA RÈGLE : sur la facture qui a fait naître le lien (celle de son premier verdict), un AUTRE compte choisi par une personne pour toute la facture ARCHIVE le lien et en fait naître un neuf, au
--   départ (« je valide moi-même »). Seulement si le lien est en service, qu'aucune autre facture ne l'a confirmé ni contredit et que le robot ne l'a posé sur aucune autre facture. Sinon, et sur
--   toute autre facture : comme avec 186 (« autre choix », le lien reste).
-- Retour arrière : scripts/192-revenir.sql, AVANT celui de 186.

do $$ begin perform set_config('app.utilisateur', 'migration', false); perform set_config('app.par_ou', 'migration', false); end $$;

do $$ begin
  if to_regprocedure('public.cle_facture_compte()') is null then raise exception '192 demande la migration 186'; end if;
  perform set_config('lock_timeout', '5s', true);
end $$;

-- ------------------------------------------------------------------ 1. Le corps de 186, mot pour mot ; la branche neuve est entre ses deux commentaires
create or replace function public.carnet_noter_facture(p_fournisseur_id uuid, p_facture_id uuid, p_reponse text, p_compte_id uuid, p_naissance text) returns void
language plpgsql
set search_path = public, pg_temp as $$
declare v_n record; v_id uuid;
begin
  if p_fournisseur_id is null then return; end if;
  if p_reponse = 'compte' then
    insert into public.carnet_comptes (fournisseur_id, cle, designation, compte_id) values (p_fournisseur_id, public.cle_facture_compte(), 'Toute la facture', p_compte_id)
      on conflict (espace_id, fournisseur_id, cle) where archive_le is null do nothing returning id into v_id;
    if v_id is not null then perform public.carnet_noter_verdict(v_id, p_facture_id, null, p_naissance); return; end if;
  end if;
  -- 192 : début de la branche
  -- Le lien en vigueur est d'abord verrouillé (comme carnet_retenir) : deux gestes passent l'un après l'autre. S'il vient d'être remplacé, les ordres suivants relisent le lien neuf.
  perform 1 from public.carnet_comptes n where n.fournisseur_id = p_fournisseur_id and n.cle = public.cle_facture_compte() and n.archive_le is null for update;
  if p_reponse = 'compte' then
    -- Le lien à remplacer, seulement si TOUT est vrai : autre compte ; en service ; né sur cette facture ; aucune autre facture ne l'a confirmé ni contredit ; le robot ne l'a posé sur aucune autre.
    select n.id into v_n
      from public.carnet_comptes n join public.comptes_comptables c on c.id = n.compte_id
     where n.fournisseur_id = p_fournisseur_id and n.cle = public.cle_facture_compte() and n.archive_le is null and n.compte_id <> p_compte_id
       and n.mode_ia <> 'sans_ia' and c.archive_le is null
       and (select v.facture_id from public.carnet_comptes_verdicts v where v.lien_id = n.id and v.ligne_id is null order by v.ordre limit 1) = p_facture_id
       and not exists (select 1 from (select distinct on (v.facture_id) v.facture_id, v.verdict from public.carnet_comptes_verdicts v
                                       where v.lien_id = n.id and v.ligne_id is null order by v.facture_id, v.ordre desc) d
                        where d.facture_id <> p_facture_id and d.verdict in ('valide', 'autre'))
       and not exists (select 1 from public.comptes_factures a where a.origine = 'automatique' and a.niveau = 'facture' and a.compte_id = n.compte_id and a.facture_id <> p_facture_id
                          and a.cree_le >= n.cree_le and public.fournisseur_lu_facture(a.facture_id) = p_fournisseur_id);
    if found then
      update public.carnet_comptes set archive_le = now(), archive_par = public.utilisateur_courant() where id = v_n.id;
      insert into public.carnet_comptes (fournisseur_id, cle, designation, compte_id) values (p_fournisseur_id, public.cle_facture_compte(), 'Toute la facture', p_compte_id) returning id into v_id;
      perform public.carnet_noter_verdict(v_id, p_facture_id, null, 'appris');
      return;
    end if;
  end if;
  -- 192 : fin de la branche
  select n.id, n.compte_id, n.mode_ia <> 'sans_ia' and c.archive_le is null as en_service into v_n
    from public.carnet_comptes n join public.comptes_comptables c on c.id = n.compte_id
   where n.fournisseur_id = p_fournisseur_id and n.cle = public.cle_facture_compte() and n.archive_le is null;
  if not found or not v_n.en_service then return; end if;
  perform public.carnet_noter_verdict(v_n.id, p_facture_id, null, case when p_reponse = 'a_choisir' then 'aucun' when v_n.compte_id = p_compte_id then 'valide' else 'autre' end);
end $$;

-- ------------------------------------------------------------------ 2. Les droits (à CHAQUE passage)
revoke all on function public.carnet_noter_facture(uuid, uuid, text, uuid, text) from public, indicateurs, robot_reflets, robot_courrier, robot_lecture;
grant execute on function public.carnet_noter_facture(uuid, uuid, text, uuid, text) to porte;

-- ------------------------------------------------------------------ 3. Les mots de la base disent vrai, puis la copie dans chaque espace (050)
comment on table public.carnet_comptes is 'Le carnet des comptes : chez un fournisseur, un article (son code, sinon sa désignation) désigne un compte, ou toute la facture désigne un compte (clé « f: », une par fournisseur). Appris des choix des personnes. Un autre choix remplace le lien d''un article ; celui de toute la facture, seulement sur la facture qui l''a fait naître, tant qu''aucune autre ne l''a utilisé.';
select public.structure_debut();
update public.registre_tables set explication = 'Le carnet des comptes : chez un fournisseur, un article désigne un compte, ou toute la facture désigne un compte. Appris des choix des personnes ; le lien d''un article est remplacé par le dernier choix, celui de toute la facture seulement par une correction sur la facture qui l''a fait naître, tant qu''aucune autre ne l''a utilisé.'
 where nom_table = 'carnet_comptes' and espace_id = public.espace_courant();
update public.mode_emploi_champs set phrase_cadenas = 'Un lien ne se modifie pas. Pour un article : choisis un autre compte sur sa ligne, il prendra sa place. Pour toute la facture : supprime le lien dans les Réglages, ton prochain choix sera retenu ; ou choisis un autre compte sur la facture qui l''a fait naître, tant qu''aucune autre facture ne l''a utilisé.'
 where objet = 'carnet_comptes' and champ = any (array['fournisseur_id', 'cle', 'code', 'designation', 'compte_id', 'archive_le']) and espace_id = public.espace_courant();
select public.structure_fin();
select public.preparer_espaces();

do $$ begin perform set_config('app.utilisateur', '', false); perform set_config('app.par_ou', '', false); end $$;
