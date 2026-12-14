# Datadog RUM for Shopify

Proof of concept for configuring Datadog RUM through an embedded Shopify app.
Built on the Shopify React Router template with App Bridge, a Polaris app shell,
and Datadog Druids form components.

## Development

Requires Node.js 22.12+, [Shopify CLI](https://shopify.dev/docs/api/shopify-cli) and Docker.

```sh
yarn install
colima start
docker compose up -d   # local Postgres
echo 'DATABASE_URL="postgresql://postgres:postgres@localhost:5432/shopify_app"' >> .env
yarn dev
```

Shopify CLI supplies the app environment and creates the development tunnel. `yarn dev`
applies the Prisma migrations to the Postgres database in `DATABASE_URL`. Prisma stores
Shopify authentication sessions.

## Checks

```sh
yarn typecheck
yarn lint
yarn test
yarn build
shopify app config validate --json
```

## Tests

| Suite       | Command                 | Runs against                    | Credentials              |
| ----------- | ----------------------- | ------------------------------- | ------------------------ |
| Unit        | `yarn test`             | Fake Admin API responses        | None                     |
| Integration | `yarn test:integration` | The dev store's Admin API       | App client ID and secret |
| E2E         | `yarn test:e2e`         | The dev storefront, in Chromium | Storefront password      |

**Unit** (`tests/unit`, Vitest) covers the configuration parsing, the Admin API
helpers in `app/rum-config.server.ts` and the App Home route loader and action.
`tests/unit/fake-admin.ts` answers each GraphQL operation by name and throws
`GraphqlQueryError` like the Shopify library does.

**Integration** (`tests/integration`, Vitest) runs the same helpers and the route loader
against `devstore-vlkpbg9v.myshopify.com` (override with `SHOPIFY_STORE`). Before the
suite, `tests/integration/global-setup.ts` gets the app credentials and exchanges them
for a 24 hour Admin API token with the
[client credentials grant](https://shopify.dev/docs/apps/build/authentication-authorization/client-credentials-grant),
on every run:

- `SHOPIFY_API_KEY` and `SHOPIFY_API_SECRET` when set (CI, from Vault).
- Otherwise `shopify app env show`, so a logged-in Shopify CLI is enough locally.

The grant only works for a store in the same Shopify organization as the app. The run
fails, rather than skips, when the credentials or the token are unavailable.

The suite changes the store: it deletes and recreates the web pixel. It reconnects a
missing pixel before starting and restores the pixel settings at the end. If a run stops
halfway, the next one starts from a pixel with the default checkout events, since the
event selection is only stored in the pixel.

**E2E** (`tests/e2e`, Playwright) checks the theme app embed on the storefront: the SDK
starts once and not-granted, views carry the attached Shopify context, and withdrawing
analytics consent stops the session. The tests answer the RUM intake themselves, so no
data reaches the store's Datadog organization. The store sits behind Cloudflare, so the
tests run one at a time with 15 s between them. The storefront-to-checkout flow is
tested in the Browser SDK repository
([DataDog/browser-sdk#5374](https://github.com/DataDog/browser-sdk/pull/5374)).

```sh
npx playwright install chromium   # once
yarn test:e2e
```

`SHOPIFY_STOREFRONT_URL` and `SHOPIFY_STOREFRONT_PASSWORD` override the dev store.

## Configuration

`shopify.app.toml` defines the app identity, URLs, scopes, and lifecycle webhooks.
Development URLs are updated automatically by Shopify CLI. The app currently
requests no resource access scopes.

## RUM setup

Open the embedded app, paste a JSON configuration object, and save it. The app
validates the values on the server and stores them in the `datadog.rum_config`
JSON app-data metafield on the authenticated store's `AppInstallation`.
Prisma continues to store authentication sessions only.

Required fields: `applicationId`, `clientToken`, and `site`. A small schema using
`@datadog/js-core/configuration` checks these fields, Replay sampling, and privacy
level. Other JSON SDK options are preserved and left to the RUM SDK to interpret;
JavaScript snippets are never evaluated. This is not full SDK validation.

Omitted Replay sampling defaults to 0% and privacy level to `mask`.
Setting `sessionReplaySampleRate` above 0 is an explicit opt-in to recording
sampled sessions. The application link uses the configured Datadog site.

Intake constants come from `@datadog/js-core/transport`, including `datad0g.com`
(staging). The app uses the SDK's `Site` type directly.
The storefront integration is added separately; saving configuration alone does
not instrument the store.

The UI lives in `app/components/rum-setup.tsx`; the route owns authentication,
loading, and saving. Druids renders after hydration because its environment
requires browser APIs; React Router's `clientLoader` and `HydrateFallback` handle
this without a mounted flag. The Datadog packages are pinned: `js-core` is an internal
SDK package with unstable APIs; Druids use in this PoC was confirmed by the owner.

See [Shopify React Router documentation](https://shopify.dev/docs/api/shopify-app-react-router)
for authentication and deployment guidance.
