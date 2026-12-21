// HOME — the way to every place in the app, as tiles: the "home_board"
// screen (api/screens/home), one menu-tiles control. What the tiles are is
// the app's menu (menu.jsx), kept to the places this person may open —
// labelled and ordered as in Configure UI → Menu (@xeplr/ui-account
// labelMenuItems) — and the forms added to the menu there, in GROUPS
// (menu.jsx), each under its heading (@xeplr/ui-factory ≥ 1.41). There is no side
// rail: the top bar's logo comes back here.
import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FactoryScreen } from '@xeplr/ui-factory'
import { labelMenuItems, useAccess } from '@xeplr/ui-account'
import { factory } from '../api/factory.js'
import { appMenu, formPlaces, byGroup } from '../menu.jsx'

export default function Home() {
  const navigate = useNavigate()
  const { access } = useAccess()
  const [screen, setScreen] = useState(null)
  const [error, setError] = useState(null)

  useEffect(() => {
    factory.loadScreen('home_board').then(setScreen, (e) => setError(e.message))
  }, [])

  const menu = useMemo(() => {
    const keys = (access && access.menus) || []
    // In groups (Hiring, Records, Automation, Settings), each under its heading.
    return byGroup(labelMenuItems(appMenu().concat(formPlaces(keys)), access))
  }, [access])

  return (
    <div className="app-page">
      <div className="app-page-main">
        {error && <div className="app-error">Could not load the home page — {error}</div>}
        {screen && <FactoryScreen document={screen} {...factory.screenProps} menu={menu} onNavigate={(item) => navigate(item.path)} />}
      </div>
    </div>
  )
}
