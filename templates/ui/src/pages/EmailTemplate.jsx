// ONE EMAIL, IN THE EMAIL DESIGNER — @xeplr/ui-factory's EmailDesignerPage
// over @xeplr/email's routes (/api/email/email-templates, api/app.js). With
// companies, it opens the company's own copy, else the one every company
// starts from, and Save makes (or updates) the company's own copy — never the
// default for anyone else (@xeplr/email 1.3). Web only: a designer is a tool
// for building, used on a computer (ui/pages.json).
//
// The values offered as you type {{ are the template's own (the ones its
// design uses). To offer more, pass `values` — [{ name, label }] — the ones
// the code that sends it fills in.
import { useParams } from 'react-router-dom'
import { EmailDesignerPage } from '@xeplr/ui-factory'
import { emails } from '../api/emails.js'

export default function EmailTemplate() {
  const { name } = useParams()
  return (
    <div className="app-page">
      <div className="app-page-main">
        <EmailDesignerPage api={emails} name={name} urlKey="email" />
      </div>
    </div>
  )
}
