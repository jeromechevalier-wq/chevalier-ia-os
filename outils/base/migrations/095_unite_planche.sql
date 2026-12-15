-- 095 : « planche » entre dans la liste des unités SAISIES (chantier C2, 15/12/2026 : l'unité d'un article interne se choisit dans une liste lue en base).
-- PLAN : pas encore installée. Installation SEULE, par son fichier, sur une base à 017 au moins (009, 014, 017 : la liste et ses trois contraintes) ; sauvegarde avant,
-- répétition à blanc, une transaction, accord de Jérôme, chaque espace. Elle ne demande aucune des migrations 088 à 094.
--
-- Ce que fait ce fichier :
--   1. liste_unites() (009) : la MÊME liste, dans le même ordre, avec « planche » juste après « plaque ». Même signature, `immutable parallel safe` ; `create or replace` garde
--      les droits posés par 009 (porte, robot_reflets, indicateurs ; rien pour public). AUCUNE autre fonction n'est touchée : normaliser_unite (002) ne change pas (« planches »,
--      au pluriel, reste refusé), liste_unites_vente (014) l'hérite d'elle-même (catalogue de vente et lignes de devis : un AJOUT, aucune ligne existante ne devient invalide).
--   2. Les trois contraintes qui lisent la liste (articles_reference_unite_liste de 009, articles_vente_unite_liste de 014, devis_lignes_unite_liste de 017) sont revalidées
--      (la fonction immuable a changé). Une contrainte déjà valide se revalide sans rien relire ; une contrainte restée « not valid » (des lignes d'avant 009 hors liste) le reste,
--      avec un avis, comme le fait poser_contrainte_liste (009) : décision prise seul, l'élargissement de la liste ne peut pas rendre une ligne invalide.
--
-- Rejouable. APRÈS un rejeu de 009 : rejouer 095 (009 est la seule à réécrire liste_unites ; elle remet l'ancienne liste, et une ligne en « planche » ferait alors passer
-- la contrainte en « not valid », avec un avis, jusqu'au rejeu de 095). Aucune ligne n'est lue ni écrite.
-- CONTRÔLE APRÈS L'INSTALLATION (un avis « reste not valid » ne bloque pas) : les trois lignes doivent être à vrai, sinon regarder les lignes hors liste avant de continuer :
--   select conname, convalidated from pg_constraint where conname in ('articles_reference_unite_liste', 'articles_vente_unite_liste', 'devis_lignes_unite_liste'); Retour arrière : scripts/095-revenir.sql (refuse s'il existe une ligne en « planche »).
-- Prouvée par les tests 10 (C2.1), 95 (C2.2, C2.3 : rejouée deux fois avec un article « planche » déjà là), 51 et 56 (rejeu complet).

create or replace function public.liste_unites() returns text[]
language sql immutable parallel safe as $$
  select array['u', 'm', 'ml', 'm2', 'm3', 'cm', 'mm', 'km', 'kg', 'g', 't', 'l', 'cl', 'sac', 'rouleau', 'boite', 'palette', 'lot',
               'forfait', 'h', 'jour', 'ens', 'paquet', 'carton', 'plaque', 'planche', 'barre', 'botte', 'seau', 'bidon', 'cartouche', 'pot',
               'tube', 'paire', 'kit']::text[]
$$;

-- Les trois contraintes qui lisent la liste : revalidées (celles qui ne le sont pas encore restent « not valid », avec un avis).
do $$
declare r record;
begin
  for r in select * from (values ('articles_reference', 'articles_reference_unite_liste'), ('articles_vente', 'articles_vente_unite_liste'),
                                  ('devis_lignes', 'devis_lignes_unite_liste')) v(t, c) loop
    if not exists (select 1 from pg_constraint k where k.conname = r.c and k.conrelid = format('public.%I', r.t)::regclass) then
      raise exception '095 : la contrainte % de % est absente (migrations 009, 014 et 017 attendues avant 095).', r.c, r.t;
    end if;
    begin
      execute format('alter table public.%I validate constraint %I', r.t, r.c);
    exception when check_violation then
      raise notice '095 : % (%) reste « not valid » : des lignes d''avant n''entrent pas dans la liste (à regarder à la main, comme 010).', r.c, r.t;
    end;
  end loop;
end $$;
