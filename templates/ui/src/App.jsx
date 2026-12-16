import { Routes, Route, Outlet, Navigate, useNavigate } from 'react-router-dom'
import { authRoutes, authFetch, NavPage, ProtectedRoute } from '@xeplr/ui-account'
import { AppSettingsPage } from '@xeplr/ui-setup'
import Home from './pages/Home.jsx'
import Tasks from './pages/Tasks.jsx'
import EditTask from './pages/EditTask.jsx'
import FlowDesigner from './pages/FlowDesigner.jsx'
import Journey from './pages/Journey.jsx'
import FlowsHome from './pages/FlowsHome.jsx'
import ConfigureUI from './pages/ConfigureUI.jsx'
import Connections from './pages/Connections.jsx'
import { appMenu, SETTINGS_KEYS } from './menu.jsx'
import EmailTemplates from './pages/EmailTemplates.jsx'
import EmailTemplate from './pages/EmailTemplate.jsx'
import FormDesigner from './pages/FormDesigner.jsx'
import FormRecords from './pages/FormRecords.jsx'
__MT_APP_UI_IMPORTS__

// Module-level (stable reference) so NavPage's memoization actually holds.
const notifications = { count: 0, onClick: () => {} }

// Rendered above the framework's built-in Profile / Change Password section.
// `key` is the menu row it matches (shown only to roles given that row); what
// people read is its label, changed in Configure UI → Menu.
// The admin places, from the app's one menu (menu.jsx): Home shows them as
// tiles too.
const settingsOverrides = appMenu().filter((p) => SETTINGS_KEYS.includes(p.key)).map((p) => ({ key: p.key, path: p.path }))


// Layout route: NavPage and the routed page are independent siblings, and this
// holds no state of its own — lifting page state up here would re-render the
// nav on every unrelated change.
function Shell() {
  const navigate = useNavigate()

  // NO SIDE RAIL: Home is the way to every place, as tiles in groups
  // (pages/Home.jsx, menu.jsx); the top bar's logo goes back to it, and the
  // settings menu (top right) has the admin places. With no drawerItems
  // @xeplr/ui-account's NavPage draws its top bar.
  return (
    <div className="app">
      {/* THE XEPLR X until you replace public/logo-wide.png (the top bar),
          public/logo.png, and the tab's public/favicon.png with your own. The
          top bar's logo links to Home (homePath). */}
      <NavPage
        logo="/logo-wide.png"
        notifications={notifications}
        settingsOverrides={settingsOverrides}
        homePath="/home"
        onHome={() => navigate('/home')}
      />
      <main className="main"><Outlet /></main>
    </div>
  )
}

export default function App() {
  return (
    <Routes>
      {/* @xeplr/ui-account supplies every auth screen — login, register,
          forgot/reset password, activate, profile, change password, and the
          RBAC admin pages. We hand it our Shell so signed-in pages render in
          our own chrome. */}
      {authRoutes({}, { layout: <Shell /> })}

__MT_SELECT_ROUTE__
      <Route element={<ProtectedRoute>__MT_GATE_OPEN__<Shell />__MT_GATE_CLOSE__</ProtectedRoute>}>
        <Route path="/" element={<Navigate to="/home" replace />} />
        <Route path="/home" element={<Home />} />
        <Route path="/tasks" element={<Tasks />} />
        {/* The task list opens its form on a page — see Tasks.jsx's onOpenRecord. */}
        <Route path="/tasks/new" element={<EditTask />} />
        <Route path="/tasks/:id" element={<EditTask />} />
        <Route path="/forms/:form" element={<FormRecords />} />
        <Route path="/email-templates" element={<EmailTemplates />} />
        {/* The email designer on one template, by its name (web only). */}
        <Route path="/email-templates/:name" element={<EmailTemplate />} />
        <Route path="/configure" element={<ConfigureUI />} />
        <Route path="/settings/connections" element={<Connections />} />
        <Route path="/settings/app" element={<AppSettingsPage base="/api/app-settings" fetch={authFetch} statusUrl="/setup/status" />} />
        <Route path="/configure/forms/:form/design/:part" element={<FormDesigner />} />
        {/* Flows — run by @xeplr/workflow inside this app's own API. */}
        <Route path="/flows" element={<FlowsHome />} />
        <Route path="/configure/flows/:flow" element={<FlowDesigner />} />
        {/* A journey: its run id joins the address once it starts, so it can be resumed. */}
        <Route path="/journey/:flow" element={<Journey />} />
        <Route path="/journey/:flow/:run" element={<Journey />} />
      </Route>

      <Route path="*" element={<Navigate to="/auth/login" replace />} />
    </Routes>
  )
}
