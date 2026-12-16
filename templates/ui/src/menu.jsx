// THE APP'S MENU — one place: every place this app has, by KEY, with its
// icon, where it goes and a line saying what it is for. Home draws it as
// tiles (pages/Home.jsx); the settings menu takes the admin ones (App.jsx).
//
// A key is a `menus` row's name and never changes. What people read is that
// row's LABEL (Configure UI → Menu), and who sees a place is the row's roles:
// @xeplr/ui-account `labelMenuItems(appMenu(), access)` keeps only the ones
// this person may open, labelled and in the order set there. A key with no
// row is dropped SILENTLY, so spell it exactly as the migration does.
import { authPath } from '@xeplr/ui-account'

/** A form added to the menu from Configure UI is the menu row "form:<its key>". */
export const FORM_MENU_PREFIX = 'form:'

const icon = (...paths) => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths.map((d, i) => (typeof d === 'string' ? <path key={i} d={d} /> : <d.tag key={i} {...d.attrs} />))}
  </svg>
)
const rect = (attrs) => ({ tag: 'rect', attrs })
const circle = (attrs) => ({ tag: 'circle', attrs })

const ICONS = {
  home: icon('M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z', 'M9 22V12h6v10'),
  mail: icon(rect({ x: 2, y: 4, width: 20, height: 16, rx: 2 }), 'M22 6l-10 7L2 6'),
  tasks: icon('M9 11l3 3L22 4', 'M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11'),
  flows: icon(rect({ x: 3, y: 3, width: 6, height: 6, rx: 1 }), rect({ x: 15, y: 15, width: 6, height: 6, rx: 1 }), 'M9 6h4a2 2 0 0 1 2 2v7'),
  switch: icon('M17 1l4 4-4 4', 'M3 11V9a4 4 0 0 1 4-4h14', 'M7 23l-4-4 4-4', 'M21 13v2a4 4 0 0 1-4 4H3'),
  plug: icon('M12 22v-5', 'M9 8V2', 'M15 8V2', 'M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8z'),
  sliders: icon('M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M1 14h6', 'M9 8h6', 'M17 16h6'),
  shield: icon('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'),
  gear: icon(circle({ cx: 12, cy: 12, r: 3 }), 'M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z'),
  form: icon(rect({ x: 3, y: 3, width: 18, height: 18, rx: 2 }), 'M3 9h18M9 21V9')
}

/**
 * The groups Home shows, in this order — each place's `group`. Inside a group
 * the places keep the menu's order (Configure UI → Menu).
 */
export const GROUPS = ['Records', 'Automation', 'Settings']

/** Places sorted into GROUPS' order, each group keeping the order it was given in. */
export function byGroup(places) {
  const rank = (p) => { const i = GROUPS.indexOf(p.group); return i === -1 ? GROUPS.length : i }
  return places.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p) - rank(b.p) || a.i - b.i).map((x) => x.p)
}

/** Every place, in the order Home shows them when Configure UI → Menu sets none. Add yours here. */
export function appMenu() {
  return [
    { key: 'Home', icon: ICONS.home, path: '/home', description: 'This page.' },
    { key: 'Tasks', group: 'Records', icon: ICONS.tasks, path: '/tasks', description: 'The sample form this app started with.' },
    { key: 'Email templates', group: 'Automation', icon: ICONS.mail, path: '/email-templates', description: 'What your emails say, in the email designer.' },
    { key: 'Flows', group: 'Automation', icon: ICONS.flows, path: '/flows', description: 'Forms one after another.' },
__MT_MENU_PLACE__
    { key: 'Connections', group: 'Settings', icon: ICONS.plug, path: '/settings/connections', description: 'The other systems this app reaches: databases, APIs, S3, Google Sheets…' },
    { key: 'Admin', group: 'Settings', icon: ICONS.shield, path: authPath('userRoles'), description: 'People and their roles.' },
    { key: 'Configure UI', group: 'Settings', icon: ICONS.sliders, path: '/configure', description: 'Forms, the menu and flows.' },
    { key: 'App settings', group: 'Settings', icon: ICONS.gear, path: '/settings/app', description: 'This install\'s own settings: databases, mail, folders.' }
  ]
}

/** The forms added to the menu from Configure UI ("form:<key>"), as places. */
export function formPlaces(menuKeys) {
  return (menuKeys || []).filter((k) => k.startsWith(FORM_MENU_PREFIX)).map((key) => ({
    key, group: 'Records', icon: ICONS.form, path: '/forms/' + key.slice(FORM_MENU_PREFIX.length), description: 'A form added to the menu.'
  }))
}

/** The admin places the settings menu (top right) also lists, by key. */
export const SETTINGS_KEYS = ['Admin', 'Configure UI', 'Connections', 'App settings']

/** Every key this app shows — Configure UI → Menu lists these, and the forms added to the menu. */
export const APP_MENU_KEYS = appMenu().map((p) => p.key)
