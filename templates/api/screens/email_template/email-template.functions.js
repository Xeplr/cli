// EMAIL TEMPLATES — the functions behind the Email templates list
// (screen email_template_list) and a dropdown of templates on any form.
//
//   emailTemplateRows (listRows)       the emails, each with whose wording it is
//                                      now; a row opens the email designer
//   emailTemplateOptions (fieldOptions) a form's dropdown of this app's emails:
//                                      data: { source: "function", function: "emailTemplateOptions" }
//   copyEmailTemplate (button)         "Make a copy…": a new email from this one
//   removeEmailTemplate (button)       "Remove": one of your own (your own
//                                      wording of a default brings it back)
//
// With companies, each company's are its own copies, else the defaults every
// company starts from (migrations-email/); saving makes the company's own
// copy and never changes a default (@xeplr/email 1.3). Without companies,
// the templates are the app's own.
var { register } = require('@xeplr/actions');
var email = require('@xeplr/email');
var { getMtConfig } = require('@xeplr/db');

function hasCompanies() {
  // getMtConfig() is always { enabled, levels, slots }: enabled once registerMTs ran with a level.
  return Boolean(getMtConfig().enabled);
}

function when(d) {
  return d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
}

/** The template store and whose templates this work reads: { store, company } (company null = the app's own). */
async function storeAndOwner(ctx) {
  var company = (ctx.tenant && ctx.tenant.mtId1) || null;
  if (hasCompanies() && !company) ctx.reject('Choose a company first');
  return { store: await email.initTemplates(), company: company };
}

register({
  name: 'emailTemplateRows',
  event: 'listRows',
  description: 'The emails this app sends, with whose wording each is now; a row opens the email designer.',
  execute: async function(ctx) {
    var s = await storeAndOwner(ctx);
    var rows = await s.store.list(s.company);
    return {
      rows: rows.map(function(t) {
        var own = s.company ? t.mtId1 === s.company : false;
        return {
          id: t.id,
          name: t.name,
          description: t.description || '',
          subject: t.subject,
          whose: own ? 'own' : 'default',
          whoseText: own ? 'Your own' : 'The default',
          whoseTone: own ? 'success' : 'muted',
          changedAt: t.recordModifiedDate || t.recordCreatedDate,
          changedText: when(t.recordModifiedDate || t.recordCreatedDate),
          link: '/email-templates/' + encodeURIComponent(t.name)
        };
      })
    };
  }
});

register({
  name: 'emailTemplateOptions',
  event: 'fieldOptions',
  description: 'This app\'s email templates, for a form\'s dropdown (data.source "function").',
  execute: async function(ctx) {
    var s = await storeAndOwner(ctx);
    return (await s.store.list(s.company)).map(function(t) { return { id: t.name, name: t.name }; });
  }
});

register({
  name: 'copyEmailTemplate',
  event: 'button',
  description: 'Makes a new email, starting from this one, under the name given.',
  inputSchema: [{ name: 'newName', type: 'string', required: true }],
  execute: async function(o) {
    var system = o.system;
    var s = await storeAndOwner(system);
    var name = String(o.input.newName || '').replace(/\s+/g, ' ').trim();
    if (!name) system.reject('Give the new email a name', { field: 'newName' });
    if (name.length > 120) system.reject('At most 120 characters', { field: 'newName' });
    if (await s.store.get(name, s.company)) system.reject('There is already an email called "' + name + '"', { field: 'newName' });
    var from = await s.store.get(system.record.name, s.company);
    if (!from || !from.document) system.reject('"' + system.record.name + '" cannot be copied');
    await s.store.save({ name: name, description: 'Started from "' + from.name + '"', document: Object.assign({}, from.document, { name: name }), mtId1: s.company || undefined }, system.user && system.user.id);
    return { message: '"' + name + '" is made — open it from the list to change what it says.' };
  }
});

register({
  name: 'removeEmailTemplate',
  event: 'button',
  description: 'Removes one of your own emails; your own wording of a default brings the default back.',
  execute: async function(o) {
    var system = o.system;
    var s = await storeAndOwner(system);
    var row = await s.store.byId(system.record.id);
    if (!row || !row.isActive || s.store.relation(row, { mtId1: s.company || undefined }) !== 'own') system.reject('Only your own emails can be removed');
    var dflt = s.company ? await s.store.get(row.name, null) : null;
    await s.store.remove(row.id, system.user && system.user.id);
    return { message: dflt && dflt.id !== row.id ? 'Your wording of "' + row.name + '" is removed — the default is used again.' : '"' + row.name + '" is removed.' };
  }
});
