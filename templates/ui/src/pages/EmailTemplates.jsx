// EMAIL TEMPLATES — the emails this app sends (to start with, the example
// "Welcome", api/migrations-email/). The list is the screen
// "email_template_list", its rows from the API's emailTemplateRows; a row
// opens the email designer on that template (EmailTemplate.jsx). Nothing
// about templates is written here.
import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { FactoryScreen } from '@xeplr/ui-factory'
import { factory } from '../api/factory.js'

export default function EmailTemplates() {
  const [screen, setScreen] = useState(null)
  const [error, setError] = useState(null)
  const navigate = useNavigate()

  useEffect(() => {
    factory.loadScreen('email_template_list').then(setScreen, (e) => setError(e.message))
  }, [])

  return (
    <div className="app-page">
      <div className="app-page-main">
        {error && <div className="app-error">Could not load the email templates — {error}</div>}
        {screen && (
          <FactoryScreen
            document={screen}
            {...factory.screenProps}
            // A row's link is /email-templates/<name> (openLink: "link").
            onOpenRecord={({ link }) => { if (link) navigate(link) }}
          />
        )}
      </div>
    </div>
  )
}
