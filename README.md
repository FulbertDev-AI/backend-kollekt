# KOLLEKT — Backend API

API REST de la plateforme KOLLEKT : authentification, espaces institution/agent/épargnant, gestion des IMF et des opérations d'épargne.

## Stack

- Node.js + Express 5
- TypeScript (module NodeNext)
- Prisma 7 + PostgreSQL (via `@prisma/adapter-pg`)
- Argon2id pour les mots de passe
- Helmet, CORS restreint, Morgan
- Tests avec `node:test` exécutés par `tsx`

## Démarrage

```bash
npm install
cp .env.example .env
npx prisma migrate deploy
npx prisma generate
npm run seed   # développement uniquement
npm run dev
```

L'API écoute par défaut sur `http://localhost:5000` (préfixe `/api`).

## Variables d'environnement

Définies dans `.env` (voir `.env.example`) :

| Variable | Rôle |
|---|---|
| `DATABASE_URL` | Chaîne de connexion PostgreSQL |
| `PORT` | Port HTTP de l'API (5000 par défaut) |
| `CORS_ORIGIN` | Origines autorisées, séparées par des virgules |
| `KOLLEKT_ADMIN_API_KEY` | Clé d'administration réservée aux intégrations |
| `SESSION_SECRET` | Secret de session |
| `SESSION_MAX_AGE_SECONDS` | Durée de session (43 200 s par défaut) |

## Scripts

| Commande | Description |
|---|---|
| `npm run dev` | Serveur en mode watch |
| `npm run build` | Compilation TypeScript |
| `npm start` | Démarrage du build |
| `npm run test` | Tous les tests |
| `npm run seed` | Données de développement (idempotent, interdit en production) |

## Structure

```text
src/
├── app.ts                 Application Express montée par domaine
├── server.ts              Démarrage et arrêt propre
├── seed.ts                Données de développement
├── config/                Client Prisma
├── middlewares/           Session, rôles, institution active, erreurs
├── routes/                Routeurs par domaine
├── services/              Logique métier et requêtes Prisma
├── validators/            Validation des entrées
├── types/                 Extension du type Request
└── generated/prisma/      Client Prisma généré
prisma/
├── schema.prisma
└── migrations/
```

Les tests sont colocalisés (`*.test.ts`) à côté des services et routeurs.

## Domaines API

| Préfixe | Usage |
|---|---|
| `/api/health` | Santé de l'API et de la base |
| `/api/auth/*` | Connexion commune, session, déconnexion |
| `/api/registrations/*` | Demandes d'inscription IMF |
| `/api/institutions/*` | Administration des institutions (SUPER_ADMIN) |
| `/api/institution/*` | Espace Responsable IMF (dashboard, supervision, performances, audit, rapprochement, branding, agences, agents, épargnants, produits, comptes) |
| `/api/collecte/*` | Espace Agent collecteur (dépôts, retraits, épargnants, comptes, historique, clôture) |
| `/api/espace/*` | Espace Épargnant (consultation uniquement) |

## Authentification et rôles

- Connexion unique `POST /api/auth/login` : `identifier` + `password`.
  - Personnel : adresse e-mail.
  - Épargnant : référence client (`EPG-…` unique globalement).
- Cookie de session `kollekt_session` HttpOnly, `SameSite=Lax`, token hashé en base, expiration et révocation.
- Verrouillage après 5 échecs pendant 15 minutes.
- Rôles : `SUPER_ADMIN`, `RESPONSABLE_IMF`, `AGENT_COLLECTEUR`, `EPARGNANT`.
- Middlewares : `requireSession`, `requirePlatformRole`, `requireRole`, `requireActiveInstitution`, `requireSaverAccess`.

## Règles multi-tenant

- L'institution provient toujours de la session (`request.auth.institutionId`).
- Tout paramètre `institutionId` fourni par le client est refusé.
- Les ressources d'une autre institution retournent `404` (pas de fuite d'existence).
- Le SUPER_ADMIN n'accède pas aux données internes des IMF.

## Règles financières

- Le solde officiel est `CompteEpargne.balance` ; il n'est jamais modifié directement depuis le frontend.
- Dépôts et retraits sont enregistrés dans une transaction Prisma atomique avec `balanceBefore`/`balanceAfter`.
- Les montants sont calculés avec `Prisma.Decimal`.
- `idempotencyKey` est unique par institution et empêche les doubles opérations.
- Une transaction confirmée n'est jamais modifiée ni supprimée.
- Les retraits ne sont pas autorisés hors ligne.

## Prisma

```bash
npx prisma validate
npx prisma migrate status
npx prisma migrate deploy
npx prisma generate
```

Ne jamais utiliser `prisma migrate reset` ni `prisma db push` sur une base existante. Toute nouvelle migration doit être présentée précisément et approuvée avant exécution.

Le client Prisma est généré dans `src/generated/prisma`. Il est configuré avec `omit: { epargnant: { pinHash: true } }` : le hash PIN ne sort que par un select explicite.

## Tests

```bash
npm run test
```

Les tests couvrent notamment : supervision institutionnelle, performances agents, journal d'audit, rapprochement, branding, création d'épargnants et références client, gestion des accès, authentification par référence client, changement de mot de passe, consultation de l'espace épargnant, isolation inter-institutions, dépôts/retraits et idempotence.
