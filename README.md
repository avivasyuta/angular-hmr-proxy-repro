# Stale component HMR update is re-applied on every page load when the index HTML is proxied

When the page HTML is served by a backend through `--proxy-config` (not by `ng serve`'s
index-html middleware), a cached component HMR update is never reset. After a later rebuild that
triggers a full page reload, every page load still applies the stale update over the fresh bundle.

Same root cause as angular/angular-cli#34163; angular/angular-cli#34177 fixed only the SSR path.

## Setup

- `src/app/app.ts`: one component with an inline template.
- `backend/server.mjs`: serves `backend/index.html` (loads `/main.js`, `/styles.css`, contains
  `<app-root>`) on `http://localhost:8099`.
- `proxy.conf.json`: proxies everything except the dev-server's own files to the backend.

```
npm install
npm run backend     # terminal 1
npm start           # terminal 2: ng serve --proxy-config proxy.conf.json
```

Open http://localhost:4200/. The page shows **Hello v1**.

## Steps

1. In `src/app/app.ts` change `Hello v1` to `Hello v2`, save.
   Log: `Component update sent to client(s).` The page shows **Hello v2**.
2. In `src/app/app.ts`, in one save, change the template to
   `<h1 class="title">Hello v3 ({{ version }})</h1>` and add a class field `version = 3;`.
   Log: `Page reload sent to client(s).`

**Actual:** the page briefly shows `Hello v3 (3)`, then switches to **Hello v2**. The same happens
on every manual reload. In the network tab `/main.js` contains `Hello v3`, and the following
`/@ng/component?c=src%2Fapp%2Fapp.ts%40App&t=...` returns the module from step 1 with `Hello v2`.

**Expected:** the page shows `Hello v3 (3)`.

Restarting `ng serve` fixes it. The bug is masked if step 2 is an HMR-able change on its own
(template text only, inline `styles`, a separate `.html`/`.css` file): that sends a new component
update and refreshes the cache.

## Cause

`packages/angular/build/src/builders/dev-server/vite/index.ts`:

- `ResultKind.ComponentUpdate` stores the update in `templateUpdates`.
- The map is cleared on `ResultKind.Full` only; later rebuilds are `ResultKind.Incremental`.
- `resetComponentUpdates` runs only in `createAngularIndexHtmlMiddleware` and the SSR middlewares.
  With `/` proxied to a backend, neither handles the page request.
- Each component chunk calls `<Component>_HmrLoad(Date.now())` at module evaluation; the
  component middleware returns the cached module and the runtime applies it with
  `ɵɵreplaceMetadata`.

## Suggested fix

In the `ResultKind.Incremental` case, after `needClientUpdate = !result.background;`:

```ts
if (needClientUpdate) {
  templateUpdates.clear();
}
```

Background results must keep the map: the `ComponentUpdate` that follows them relies on it.
Applying this change to `node_modules/@angular/build/src/builders/dev-server/vite/index.js` and
restarting `ng serve` makes step 2 show `Hello v3 (3)`.

## Environment

```
@angular/build 22.3.0, @angular/cli 22.3.0, @angular/core 22.3.2
Node 26.13.0, npm 11
macOS
```
