// EMAIL TEMPLATES — @xeplr/email's routes (list, one, save, remove, preview),
// mounted at /api/email (app.js) for the Email templates page and its email
// designer (ui/src/pages/EmailTemplates.jsx, EmailTemplate.jsx).
//
// Every route checks its own permission (requireApi; the rows are in
// @xeplr/email's migrations-auth, in XEPLR_AUTH_MIGRATIONS). Whose templates
// a request reads and saves:
//   - an app with companies (tenancy): always ONE company's — its own
//     copies, else the ones every company starts from (migrations-email/).
//     Saving never changes those: the company gets its own copy
//     (@xeplr/email 1.3). A request naming no company is refused.
//   - an app without: the app's own templates.
var email = require('@xeplr/email');
var { requireApi } = require('@xeplr/base-apis');
var { getMtContext, getMtConfig } = require('@xeplr/db');

/** Whether this app keeps its data per company (registerMTs at boot). */
function hasCompanies() {
  // getMtConfig() is always { enabled, levels, slots }: enabled once registerMTs ran with a level.
  return Boolean(getMtConfig().enabled);
}

function oneCompany(req, res, next) {
  if (!hasCompanies() || getMtContext().mtId1) return next();
  res.status(400).json({ code: 'NO_COMPANY', message: 'Choose a company first.' });
}

/** { router, catalog } for createApp's routes, behind the app's member gate. */
function emailTemplates(memberGate) {
  return {
    router: [memberGate, oneCompany, email.templatesRouter({
      requireApi: requireApi,
      owner: function() { return hasCompanies() ? { mtId1: getMtContext().mtId1 } : {}; }
    })],
    catalog: email.templatesCatalog
  };
}

module.exports = emailTemplates;
