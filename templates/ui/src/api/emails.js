// MODEL LAYER — the email templates, through @xeplr/email's routes (mounted at
// /api/email in api/app.js). authFetch adds the token and the chosen company,
// so every call is that company's: its own copies, else the defaults.
import { authFetch } from '@xeplr/ui-account'
import { createEmailApi } from '@xeplr/ui-factory/model'

export const emails = createEmailApi({ fetch: authFetch, base: '/api/email' })
