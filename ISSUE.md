# Issue draft for angular/angular-cli

Repository: https://github.com/angular/angular-cli/issues/new?template=1-bug-report.yaml
Reproduction: https://github.com/avivasyuta/angular-hmr-proxy-repro

---

## Title

`ng serve`: stale component HMR update is re-applied on every page load when the index HTML is served through `--proxy-config`

## Command

serve

## Is this a regression?

Unknown. Component HMR exists since v19, and the reset in the index-html middleware was added
together with it, so the proxied case has probably never worked.

## Description

The dev server keeps component HMR updates in the `templateUpdates` map and serves them from
`/@ng/component?c=<id>`. Every component chunk calls `<Component>_HmrLoad(Date.now())` when its
module is evaluated, so the map is read on every page load, not only right after a live update.

The map is cleared in two places. The first is the `ResultKind.Full` branch in
`builders/dev-server/vite/index.ts`, which only runs for the initial build. The second is
`resetComponentUpdates()`, which `createAngularIndexHtmlMiddleware` and the SSR middlewares in
`tools/vite/plugins/setup-middlewares-plugin.ts` call when they serve a page.

When the application's page HTML is not served by `ng serve`, neither of those middlewares sees
the page request. This is the case when a backend renders the page and `--proxy-config` forwards
`/` to it, with `ng serve` providing only the bundles. The later `ResultKind.Incremental` rebuilds
leave the map untouched, so the cached update outlives every rebuild.

The visible result needs two edits to the same component. The first is an HMR-able change, which
gets cached. The second is a non-HMR-able change, which triggers a full reload. From then on every
page load first renders the fresh bundle and then `ɵɵreplaceMetadata` applies the stale update
from the cache on top of it. The component shows the old template. If the component's metadata
changed shape between the two edits, the stale update can also throw at runtime, because the
template function of the cached update references metadata the new class no longer has. The only
recovery is restarting `ng serve` or disabling component HMR with `NG_HMR_TEMPLATES=0` or
`--no-hmr`.

angular/angular-cli#34163 reported the same mechanism for SSR. angular/angular-cli#34177 added the
reset to the SSR middlewares only, so the proxied-HTML case is still affected.

## Minimal Reproduction

https://github.com/avivasyuta/angular-hmr-proxy-repro (README has the steps)

- `src/app/app.ts`: one component with an inline template `Hello v1`.
- `backend/server.mjs`: serves a page that loads `/main.js` and contains `<app-root>` on :8099.
- `proxy.conf.json`: proxies everything except the dev-server's own files to the backend.

1. `npm run backend`, `npm start`, open http://localhost:4200/ (shows `Hello v1`).
2. Change `Hello v1` -> `Hello v2`, save. Log: `Component update sent to client(s).`
   Page shows `Hello v2`.
3. In one save change the template to `<h1 class="title">Hello v3 ({{ version }})</h1>` and add
   a class field `version = 3;`. Log: `Page reload sent to client(s).`

Actual: the page flashes `Hello v3 (3)` and settles on `Hello v2`, on this and every later
reload. In the network tab `/main.js` contains `Hello v3`, and the request that follows it,
`/@ng/component?c=src%2Fapp%2Fapp.ts%40App&t=...`, returns the step 2 module with `Hello v2`.

Expected: the page shows `Hello v3 (3)`.

Step 3 must be a non-HMR-able change: a template-only, inline `styles`, or external
`.html`/`.css` change sends a new component update and refreshes the cache, which masks the bug.

## Exception or Error

None in this reproduction (the symptom is the stale template). With a component whose
`@Component` metadata changed between the two edits the stale update can throw during
`createComponentLView`, for example `NG03004` when an `animations` entry was removed.

## Your Environment

```
Angular CLI: 22.3.0
Node: 26.13.0
Package Manager: npm 11.20.0
OS: darwin arm64 (macOS 27.0.1)

@angular/build        22.3.0
@angular/cli          22.3.0
@angular/core         22.3.2
@angular/compiler-cli 22.3.2
typescript            6.0.3
vite                  8.4.1
esbuild               0.28.2
```

## Anything else relevant?

Suggested fix, verified against the reproduction by patching
`node_modules/@angular/build/src/builders/dev-server/vite/index.js`: in the
`ResultKind.Incremental` case, right after `needClientUpdate = !result.background;`, drop the
cached updates when a client update (full reload) is about to be sent, since the rebuilt bundle
already contains every change the cache held:

```ts
case ResultKind.Incremental:
  assert(serverUrl, 'Vite dev server server should be active and configured.');
  needClientUpdate = !result.background;
  if (needClientUpdate) {
    templateUpdates.clear();
  }
  ...
```

Background results keep the map: the `ComponentUpdate` that follows a background rebuild relies on
it. With the patch, step 3 above makes `/@ng/component` return an empty body and the page shows
`Hello v3 (3)`.

An alternative is to call `resetComponentUpdates()` from a middleware that sees every navigation,
but with a proxied index there is no such request on the dev server, so clearing on the rebuild
side is the more reliable place.
