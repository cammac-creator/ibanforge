# IBANforge : où va ce qui n'est plus dans la carte

**24.12.2026** : la carte a été réécrite une seconde fois (faits et protections restent, recettes sortent) ; la version
d'avant est `AGENTS-avant-20261224.md`. Le changement de fond est la règle 1 : la session Claude Code qui a écrit un
changement le fusionne elle-même (audit du 24.12.2026), et ce que seul l'intégrateur portait est dans la carte, « Before a merge ».
Ce qui suit décrit la réécriture du 19.12 ; là où il parle de « la session principale »
ou de la section « Who does what » (retirée), la carte du jour a raison.

Réécriture du 19.12.2026 (audit des règles, « les quatre étages »). Rien n'est perdu : l'ancien texte est
gardé mot pour mot à côté, `AGENTS-avant-20261219.md` (« A:n » = sa ligne n) et `CLAUDE-avant-20261219.md`
(« C:n »). La carte est `AGENTS.md` à la racine ; `CLAUDE.md` n'est plus que `@AGENTS.md`.

| | Avant | Après |
|---|---:|---:|
| `AGENTS.md` (lu par Codex) | 41 008 octets | 11 989 octets, 141 lignes |
| `CLAUDE.md` (lu par Claude Code) | 41 579 octets, autre texte | 11 octets, renvoi vers la carte |

Les deux fichiers divergeaient (plusieurs règles « non négociables » absentes de `CLAUDE.md`, dont
« never extract a competitor's site actively »). Il n'y a plus qu'un texte : les deux agents lisent la même loi.

## 1. Les garde-fous signalés par la contre-vérification de l'audit

| Garde-fou | Où il est |
|---|---|
| Ne jamais croiser `answer_sources_daily` ni `page_views_daily` avec une table qui porte une clé, une adresse, un référent ou une heure ; le test ne lit que le SQL du dépôt | carte, « Production data », trois puces, avec la phrase « an ad hoc counting script is held by this text alone » |
| `envois/envoyer.py` du mandat de visibilité : ne jamais le relancer (il renverrait des mails à des tiers) | carte, « What stays with Claude-Alain », puce du 04.11 ; le mandat lui-même (dossier privé sous `docs/internal/`) n'est pas modifié et le dit aussi |
| Les branches `registre-gr-*` « are not to be revived » ; `vps-migration` et `registre-gr-*` jamais fusionnées | carte, « Data » (phrase d'origine, mot pour mot) et « Who does what » ; détail : `surcouche.md` |
| Règle 11 (données personnelles de la production) et sauvegardes : les refus des réglages ne tiennent ni Codex ni le shell | carte, règle 11 mot pour mot, plus la phrase « Only Claude's settings refuse part of this… » |
| « Never extract a competitor's site actively (invented IBANs sent to its validator) without Claude-Alain's explicit consent » | carte, « Data », règle du 28.10, mot pour mot |
| Pas de verrou possible sur `main` sans réécrire l'intégrateur : garder le texte | carte, règle 1 (« the rule is the protection »), qui dit maintenant qui fusionne |

Oublis relevés par la contre-vérification :

| Oubli | Où il est |
|---|---|
| L'intégrateur fusionne et pousse lui-même sur `main` | carte, règle 1 : la fusion appartient à la seule session principale Claude Code ; tout autre agent s'arrête à une PR verte. Ce qu'est « la session principale » n'est défini nulle part : à lui de le dire |
| Codex n'a aucune liste de refus | carte, règle 11, phrase ajoutée |
| `.vercel/project.json` encore présent (racine et `frontend/`, ignoré par git) | carte, « Deployment » : ne jamais lancer `vercel`. Effacer ces deux dossiers reste à faire (hors de ce périmètre) |
| `origin/vps-migration` existe sur le dépôt distant | la carte garde l'interdiction de fusionner ; supprimer la branche demande son accord (copies d'une autre session) |
| La compétence `ibanforge-integrer` prescrit encore la mémoire figée | hors de ce périmètre (fichier de la compétence) ; à corriger par la session principale |

## 2. Ce qui reste à lui : une seule liste

Trois listes se contredisaient (étiquette de l'intégrateur, choix du 20.11, règle générale). La carte donne la
liste de la carte de choix qu'il a acceptée le 20.11 (« Oui, et pareil à l'avenir » : un prix, un quota, un texte
légal, une nouvelle page ou fonction, un message à quelqu'un, une dépense), la publication npm (03.12, note de la
session dans le registre des décisions), l'approbation de chaque publication de paquet, et le changement de
réplicas ou de taille du volume chez Railway. L'étiquette `integrateur:attente-claude-alain` garde sa liste
(prix, quotas, registres, textes légaux, infrastructure) parce que la compétence de l'intégrateur la tient
encore ; la carte ajoute « sauf décision datée qui le couvre », ce que la compétence exige déjà. La levée du
30.11 ne couvre que les sources de données, celle du 03.12 la visibilité auprès des assistants, celle du 27.11 le
compte client. Rien n'a été desserré.

## 3. L'ancien `AGENTS.md`, bloc par bloc

| Bloc | Où il va |
|---|---|
| A:1-9 Deux fichiers « qui disent la même chose » ; `handover.md` avant le premier commit | supprimé : un seul fichier. `handover.md` se lit à la demande (sections 1-8 et 10) : sa section « Work in flight » est arrêtée au 20.11 |
| A:11-17 Les trois zones | carte, en-tête (une phrase) ; versions : règle 3 |
| A:23-26 Règle 1 | carte, règle 1, avec qui fusionne |
| A:28-34 Règle 2 | carte, règle 2, plus deux phrases de C:115-119 (« ne jamais déclarer ce balayage terminé ») et l'interdiction de `--no-verify` |
| A:36-44 Règle 3 | carte, règle 3 (courte) ; texte entier : `deploiement.md` |
| A:46-53 Règle 4 | carte, règle 4, plus le piège `npm run check | grep … && git push` (fiche d'état du projet) |
| A:55-58 Règle 5 | carte, règle 5 |
| A:60-62 Règle 6 | carte, règle 6, plus « read-only at runtime » (C:335) |
| A:64-72 Règle 7 | carte, règle 7, avec l'exception de la session principale pour le seul geste Railway ; l'image ancienne et la fusion `75bba7df` gardées |
| A:74-76 Règle 8 | carte, règle 8 |
| A:78-80 Règle 9 | carte, règle 9 (une ligne, gardée pour la numérotation que le code cite) |
| A:82-84 Règle 10 | carte, règle 10, plus `fetch` et rebase, et la publication npm en cours (C:139-150) |
| A:86-94 Règle 11 | carte, règle 11, mot pour mot |
| A:98-111 Commandes | `deploiement.md` |
| A:117 Railway | carte, « Deployment » (toutes les interdictions) ; texte entier : `deploiement.md` |
| A:118-125 Preuve du site | carte, « Deployment » |
| A:126-128 Réseau Docker du site | `deploiement.md` (le script de déploiement le refait seul) |
| A:129-131 « Suisse », jamais une ville | carte, « Deployment » |
| A:132-140 Robots de données | `deploiement.md` (forme tenue par `scripts/workflow-hardening.test.ts`) |
| A:141-144 Paquets et environnement `publication` | carte, « What stays with Claude-Alain » (« no agent approves one, not even through the API ») ; détail : `deploiement.md` |
| A:145-148 Histoire de Vercel | périmé (projet supprimé le 10.11.2026, aucun `vercel.json`) ; une ligne de piège dans la carte |
| A:154-168 Clés d'administration | carte, « Traps » (une porte, une liste) ; détail : `administration-et-comptage.md` |
| A:169-172 Programmes hors du dépôt | carte, « Traps » ; détail : `administration-et-comptage.md` |
| A:173-176 Fichier d'audit | carte, « Traps » |
| A:177-212 Sauvegardes, migrations, deux tables de comptage | règles : carte, « Production data », y compris le chemin du signal des pages vues (le navigateur ne poste qu'au site, jamais à l'API) ; fonctionnement des modules et noms des tests : `administration-et-comptage.md` |
| A:213-215 Règle de sécurité du contenu | carte, « Traps » |
| A:216-220 `.env.example` | `deploiement.md` (tenu par `scripts/env-example.test.ts`) |
| A:221-225 Exports de pages | `administration-et-comptage.md` (le script refuse, un test veille) |
| A:231 Collecte du 06.11 | carte, « Data », mot pour mot sauf la phrase de raccord avec le 28.10 (« Cette précision remplace… »), qui ne protège rien |
| A:232-237 Verdict sur un code de banque | carte, « Data » (un registre partiel jamais dans `NATIONAL_REGISTERS`) ; le pourquoi : `handover.md`, section 3 |
| A:238-240, 257-259 Registres et `data-sources.md` | carte, « Data » |
| A:241-250 Les « 25 » | carte, « Traps » (une phrase) ; détail : `quotas-et-mcp.md` |
| A:251-254 Une seule boîte d'envoi `@ibanforge.com` | carte, « What stays with Claude-Alain » |
| A:255-256 Prix, données pré-rendues | se lit dans le code (`src/middleware/x402.ts`, `frontend/data/`) |
| A:260 Registres partiels en fichier privé : deux listes à la main | `surcouche.md` |
| A:261-263 Outils MCP | `quotas-et-mcp.md` (trois tests tiennent chaque phrase) |
| A:264-276 Règle du 28.10 | carte, « Data » ; la queue technique (`GET /health`, `withdrawn_unmatched`) : `surcouche.md` |
| A:277-377 Famille sous conditions, surcouche, tirage | interdictions : carte, « Data », y compris « le nom du dépôt privé du tirage et son jeton ne s'écrivent nulle part ici, `/health` ne les rend jamais » ; membres, recharge, retrait, tirage : `surcouche.md` |
| A:380-410 « Work in progress, at 10 September 2026 » | les registres sont en service : les interdictions vont dans la carte (note grecque en entier, numéro d'entreprise serbe jamais servi, branches jamais ranimées), le reste dans `surcouche.md` |
| A:412-424 Essai à la semaine | `quotas-et-mcp.md` (tenu par `src/lib/trial-figures-static.test.ts`) |
| A:430-432 `docs/internal/` jamais publié | carte, règle 2 |
| A:436-440 Une seule feuille de route | carte, « Who does what » (« never a second ») ; la tenir à jour n'est plus un devoir de suivi des sessions (choix du 19.12.2026 rapporté par l'audit des règles) |
| A:441-443 Une page HTML par chantier | supprimé comme obligation : même raison ; Claude-Alain lit en ligne, pas en local |
| A:449-453 Qui fait quoi | carte, « Who does what » |
| A:455 `frontend/AGENTS.md` | carte, « Who does what » |
| A:459-494 Remettre une PR à l'intégrateur | carte : l'essentiel et l'étiquette qui le concerne ; texte entier : `deploiement.md` |

## 4. Ce que seul l'ancien `CLAUDE.md` disait

| Bloc | Où il va |
|---|---|
| C:3 Description du produit | carte, en-tête |
| C:10-61 Pile, arborescence, quatre outils MCP | périmé : huit routes listées pour bien plus dans `src/routes/`, quatre outils pour onze dans `src/mcp/inventory.ts`, « adaptateur de 25 lignes » pour un fichier plus long ; le fait encore vrai (mod97 hors du dépôt, `iban-core` = `npm:ibanforge@2.1.0`, filet `src/lib/iban-core-contract.test.ts`) : carte, « Traps » |
| C:65-67 Code et commits en anglais, « conventional commits » | la langue est contredite par les règles communes (tout en français) et par la pratique ; le préfixe `feat:`/`fix:` reste une habitude libre, aucun outil ne le lit |
| C:68-72 TypeScript strict, erreurs, tests, formatage | se lit dans la configuration de lint et la CI |
| C:73, 66 Prénom, langue avec lui | règles communes |
| C:87-119 Dépôt public | carte, règle 2 (fixtures, « ne jamais déclarer ce balayage terminé ») |
| C:133-155 Sessions parallèles | carte, règle 10 (`fetch` et rebase, publication npm en cours, `main` rouge) |
| C:157-169 Table des routes et des prix | périmée et incomplète ; les prix vivent dans `src/middleware/x402.ts` (décision à lui) |
| C:171-183 Commandes | fausse (oubliait prettier et le contrôle des dépendances) ; la bonne : `deploiement.md` |
| C:242-244 Docker en deux étapes, santé à 30 s | se lit dans le `Dockerfile` |
| C:319-327 Variables, refus de démarrer | `deploiement.md` |
| C:331 x402 ne s'ouvre jamais par défaut | carte, « Traps » |
| C:335 Comptes jamais écrits en dur dans une surface servie | carte, « Traps » (tenu par `src/routes/dataset-claims.test.ts`) |
| C:358-394 Membres appliqués le 28.10, le 18.11, le 30.11 | `surcouche.md` (même contenu, version de `AGENTS.md`) |
| C:530-532 Page privée du journal de l'intégrateur | lue par la compétence de l'intégrateur, hors de la carte |

## 5. Ce que le code attendait des consignes

- Des commentaires citent « rule 3 », « rule 4 », « rule 6 », « rule 8 » et « règle 11 » d'`AGENTS.md`, et
  `integrateur.py` cite la règle 6 : les règles 1 à 11 gardent leurs numéros et leur sujet.
- D'autres commentaires renvoient à `CLAUDE.md` pour les fixtures inventées, les comptes jamais écrits en dur et
  `bic.sqlite` en lecture seule : ces trois règles sont dans la carte, que `CLAUDE.md` importe.
- `src/routes/agent-docs.test.ts` exige que chaque fichier Markdown de la racine figure dans `context7.json` :
  aucun fichier n'a été ajouté à la racine.
- La compétence de l'intégrateur donne `AGENTS.md` comme grille à son relecteur : toutes les règles de la grille
  (dépôt public, `Intl`, `bic.sqlite`, verrou npm, infrastructure, ce qui est à lui) y sont.

## 6. À faire ailleurs (hors de ce périmètre)

- Effacer `.vercel/` à la racine et sous `frontend/` (ignorés par git).
- Supprimer les branches `registre-gr-*` et `vps-migration` (locales et distante) : copies d'une autre
  session, son accord d'abord ; la phrase « not to be revived » ne part qu'après.
- Renommer ou retirer `envois/envoyer.py` du mandat, puis garder la ligne de la carte.
- La fiche d'état du projet et le protocole commun citent encore `CLAUDE.md` et `docs/handover.md` comme
  règles ; la compétence `ibanforge-integrer` écrit encore dans une fiche de mémoire arrêtée au 29.10.
