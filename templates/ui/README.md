# __NAME__ — ui

The React app (Vite), using `@xeplr/ui-account` for sign-in and the app shell and `@xeplr/ui-factory` for forms.

```bash
npm run dev       # http://localhost:__UI_PORT__
npm run build     # → dist/
```

`.env` holds the port and where the sign-in service and the API are; `vite.config.js` proxies `/auth/api` to sign-in and `/api` (and `/health`, `/whoami`, `/setup`) to the API. A new data prefix must be added there too.

## Layout

| Path | What |
|---|---|
| `src/main.jsx` | `ThemeProvider` (required — the theme's colours exist only inside it) and `AccessProvider` |
| `src/App.jsx` | routes, the top bar (`NavPage`, no side rail; the logo goes Home) and the settings menu (`settingsOverrides`) — **by key**, never by label |
| `src/menu.jsx` | every place (`appMenu()`: key, group, icon, path, description) — Home's tiles and the settings menu's admin places; forms added to the menu are `form:<key>` |
| `src/api/factory.js` | the calls to the API's forms routes — with `authFetchFile`, so a form's stored pictures show as thumbnails |
| `src/pages/Tasks.jsx` | the sample list. It opens records on a **page** (`onOpenRecord` → `/tasks/new`, `/tasks/:id`), and `EditTask.jsx` is that page — it also holds the task form's **front-end hooks** (`TaskHooks extends FactoryHooks` — every method calls `super`, including `step`, run before a stepper moves) and sends **Done** back to the list |
| `/settings/app` (in `src/App.jsx`) | **App settings** — `@xeplr/ui-setup`'s `AppSettingsPage` on `/api/app-settings`, Super Admin only (menu row `App settings`). Re-skin it with `design={...}`; a design must render the ids in that package's README or it does not load |
| `src/pages/Connections.jsx` (`/settings/connections`) | **Connections** — `@xeplr/ui-connections`' `ConnectionsPage` on `/api/connections` (menu row `Connections`, admins). Google Sheets, Shopify, databases, APIs, S3: each type's own fields; the open form is in the address (`?connection=`). Re-skin with `design={...}` |
| `src/pages/ConfigureUI.jsx` | Configure UI (Super Admin): `Forms.jsx` and `MenuSettings.jsx` tabs; `FormDesigner.jsx` designs one form |
| `src/pages/FormRecords.jsx` | opens any published form — what a form added to the menu links to |

## Rules

- `authFetch` returns the **parsed body**, not a Response — no `.json()`.
- **Every place is a Home tile** (`src/menu.jsx` `appMenu()`): a **key** that exists as a menu row (or it is dropped silently), a **group** (`GROUPS`), an **icon**, its **path** and a one-line **description**. Order: the menu rows' `sortOrder`, then Configure UI → Menu.
- **The xeplr X** is the sample logo, tab icon and phone icon: `public/logo-wide.png` (the top bar), `public/logo.png`, `public/favicon.png`, `public/apple-touch-icon.png`. Replace the files with your own. The rail's top button is ☰; an open menu closes on a click outside it.
- No side rail: `--app-rail-width` in `src/index.css` is 0 (the top bar sits in the page). Bring back `drawerItems` and it must be 48px again.
- **Phones work without extra code.** The top bar is the same on a phone, and Home's tiles go two to a row. Forms and lists made in the designer stack themselves (`@xeplr/ui-factory`); tables keep scrolling sideways with their row buttons pinned on screen (`@xeplr/ui-table`). A page you write by hand follows the same rules in the phone block at the bottom of `src/index.css`: inputs 16px or larger (or iOS zooms the page), buttons 44px tall, tables that scroll inside their own box, nothing a fixed width wider than the screen.
- **Eight themes, each person's own choice**: settings menu (the gear) → Theme — Dark, Medium, Forest, Ocean, Light, Bright, Sand, Slate (`@xeplr/ui-account`), remembered on that browser. So a page written by hand takes its colours from the `--xeplr-*` variables (`var(--xeplr-accent)`, `var(--xeplr-text-primary)`…), never a fixed colour: `.app-btn` and links in `.main` already do.
- Set page backgrounds on a container inside the theme, never on `body`.
- **`pages.json` lists every route**: `documents` (drawn from screens — works in any renderer, a phone app included) or `webOnly` (written by hand, with the reason). `npm run pages` prints the warnings: each web-only page, each route not listed, each listed page no route has. The pre-commit hook runs the same check with `--check`, which fails the commit on all but a listed web-only page. `npm install` here points git at `../.githooks`, where that hook is. Configure UI → Menu tags web-only items.
