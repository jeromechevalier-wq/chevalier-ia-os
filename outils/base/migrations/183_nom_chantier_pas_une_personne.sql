-- 183 : UN TEXTE QUI DÉSIGNE UNE PERSONNE N'EST PAS UN NOM DE CHANTIER (23/12/2026 ; suite de 136, 158, 166 et 177).
-- PAS ENCORE INSTALLÉE. À installer APRÈS 136 (garde en tête) ; marche avec ou sans 158, 166 et 177, avant ou après 178 et 180. Sauvegarde, répétition à blanc, UNE transaction
-- (psql -X -1 -v ON_ERROR_STOP=1, set local lock_timeout = '5s'), comptage avant et après (nombre de lignes de noms_chantiers_lus inchangé). Rejouable.
-- Modifie des données existantes : NON. Aucune table, colonne ni ligne touchée. Aucune fonction « security definer ».
--
-- POURQUOI : sur un bon, la case « chantier » dit parfois qui a pris la marchandise (« PRIS PAR LUC »). Au premier choix, la mémoire retenait « PRIS PAR LUC = chantier X », puis proposait X
-- sur tous les bons suivants de cette personne.
--
-- CE QUE FAIT CE FICHIER : tout ce qui retient ou propose un chantier (136, 158, 166, 177) demande d'abord à nom_chantier_est_depot(clé) si le texte est à écarter. C'est donc le SEUL endroit
-- changé : elle répond aussi « oui » pour une personne. Rien n'est plus retenu ni proposé d'après ces textes, et l'écran dit « pas un chantier », comme pour « Dépôt ».
--   - Une ligne déjà retenue pour un tel texte RESTE (visible et supprimable dans les Réglages), mais ne propose plus rien.
--   - Un texte qui porte aussi un chantier (« PRIS PAR LUC CHANTIER VILLA DES PINS ») est écarté en entier : rien n'est découpé ni deviné. Le choix d'une personne marche comme avant.
-- LIMITE : un nom de personne SEUL (« LUC ») ne se distingue pas d'un nom de chantier : il est encore retenu.
--
-- EN-TÊTE DE MISE EN SERVICE : (1) APRÈS TOUT REJEU DE 136 (donc aussi de 007) : REJOUER 183. (2) Retour arrière : scripts/183-revenir.sql, AVANT celui de 136.

do $$ begin
  if to_regprocedure('public.nom_chantier_est_depot(text)') is null then raise exception '183 demande la migration 136'; end if;
end $$;

-- La clé (norme_nom_chantier : sans casse, accents ni ponctuation) contient « pris par », « ramené par » ou « commande de », où que ce soit, en mots entiers. « pris pa » et « pris apr » : fautes de frappe.
create or replace function public.nom_chantier_est_personne(p_cle text) returns boolean
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select coalesce(p_cle ~ '(^| )(pris(e|es)? (par|pa|apr)|ramen(er|e|es|ee|ees) par|commandes? (de|d|par))( |$)', false)
$$;
comment on function public.nom_chantier_est_personne(text) is 'Vrai si le texte lu (sa clé) dit qui a pris, rapporté ou commandé la marchandise : ce n''est pas un nom de chantier.';

-- Corps de 136, plus la personne. Le nom reste : toutes les fonctions de la mémoire l'appellent.
create or replace function public.nom_chantier_est_depot(p_cle text) returns boolean
language sql immutable parallel safe
set search_path = public, pg_temp as $$
  select coalesce(p_cle ~ '^((au|le|du|notre) )?depots?( |$)', false) or public.nom_chantier_est_personne(p_cle)
$$;
comment on function public.nom_chantier_est_depot(text) is 'Vrai si le texte lu (sa clé) n''est pas un nom de chantier : « Dépôt » et ses variantes, ou une personne (nom_chantier_est_personne). Jamais retenu, jamais proposé.';

do $$
declare f text; r text;
begin
  foreach f in array array['nom_chantier_est_personne(text)', 'nom_chantier_est_depot(text)'] loop
    execute format('revoke all on function public.%s from public, indicateurs, robot_reflets', f);
    foreach r in array array['robot_courrier', 'robot_lecture'] loop
      if exists (select 1 from pg_roles where rolname = r) then execute format('revoke all on function public.%s from %I', f, r); end if;
    end loop;
    execute format('grant execute on function public.%s to porte', f);
  end loop;
end $$;
