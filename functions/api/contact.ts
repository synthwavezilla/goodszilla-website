// Cloudflare Pages Function: POST /api/contact
// Receives the site's contact, "Get The Guide" and newsletter forms, checks Turnstile, then emails or adds to HubSpot

interface Env {
  TURNSTILE_SECRET?: string;
  ZEPTOMAIL_TOKEN?: string;
  ZEPTOMAIL_URL?: string;
  MAIL_FROM?: string;
  CONTACT_TO?: string;
  HUBSPOT_TOKEN?: string;
  HUBSPOT_LIST_ID?: string;
}

type Field = { label: string; value: string; email?: boolean };
type Body = { kind?: string; form?: string; fields?: Field[]; name?: string; email?: string; token?: string; page?: string };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_BODY = 20_000;

const json = (status: number, data: Record<string, unknown>) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

const clip = (s: unknown, max: number) => (typeof s === 'string' ? s.trim().slice(0, max) : '');

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

async function verifyTurnstile(env: Env, token: string, ip: string | null) {
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET!);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);
  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
  const data = (await res.json()) as { success?: boolean };
  return data.success === true;
}

async function sendMail(env: Env, subject: string, rows: [string, string][], replyTo?: { address: string; name: string }) {
  const html = `<table cellpadding="6">${rows.map(([k, v]) => `<tr><td valign="top"><b>${escapeHtml(k)}</b></td><td>${escapeHtml(v).replace(/\n/g, '<br>')}</td></tr>`).join('')}</table>`;
  const text = rows.map(([k, v]) => `${k}: ${v}`).join('\n');
  const auth = env.ZEPTOMAIL_TOKEN!.startsWith('Zoho-') ? env.ZEPTOMAIL_TOKEN! : `Zoho-enczapikey ${env.ZEPTOMAIL_TOKEN}`;
  const res = await fetch(env.ZEPTOMAIL_URL || 'https://api.zeptomail.com/v1.1/email', {
    method: 'POST',
    headers: { Authorization: auth, 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({
      from: { address: env.MAIL_FROM, name: 'Goodszilla website' },
      to: [{ email_address: { address: env.CONTACT_TO } }],
      ...(replyTo ? { reply_to: [replyTo] } : {}),
      subject: subject.replace(/[\r\n]+/g, ' '),
      htmlbody: html,
      textbody: text,
    }),
  });
  if (!res.ok) throw new Error(`ZeptoMail ${res.status}: ${await res.text()}`);
}

// Same destination the old Divi newsletter used: a HubSpot contact (and list, if set)
async function addToHubSpot(env: Env, email: string, name: string) {
  const headers = { Authorization: `Bearer ${env.HUBSPOT_TOKEN}`, 'Content-Type': 'application/json' };
  const res = await fetch('https://api.hubapi.com/crm/v3/objects/contacts/batch/upsert', {
    method: 'POST',
    headers,
    body: JSON.stringify({ inputs: [{ idProperty: 'email', id: email, properties: { email, ...(name ? { firstname: name } : {}) } }] }),
  });
  if (!res.ok) throw new Error(`HubSpot upsert ${res.status}: ${await res.text()}`);
  if (!env.HUBSPOT_LIST_ID) return;
  const data = (await res.json()) as { results?: { id: string }[] };
  const id = data.results?.[0]?.id;
  if (!id) return;
  const list = await fetch(`https://api.hubapi.com/crm/v3/lists/${encodeURIComponent(env.HUBSPOT_LIST_ID)}/memberships/add`, {
    method: 'PUT',
    headers,
    body: JSON.stringify([id]),
  });
  if (!list.ok) throw new Error(`HubSpot list ${list.status}: ${await list.text()}`);
}

export async function onRequestPost({ request, env }: { request: Request; env: Env }) {
  if (!env.TURNSTILE_SECRET || !env.ZEPTOMAIL_TOKEN || !env.MAIL_FROM || !env.CONTACT_TO) {
    console.error('contact: missing env (TURNSTILE_SECRET, ZEPTOMAIL_TOKEN, MAIL_FROM, CONTACT_TO)');
    return json(500, { error: 'The form is not available right now, please email info@goodszilla.ca.' });
  }

  const raw = await request.text();
  if (raw.length > MAX_BODY) return json(413, { error: 'Message is too long.' });
  let body: Body;
  try {
    body = JSON.parse(raw) as Body;
  } catch {
    return json(400, { error: 'Bad request.' });
  }

  const token = clip(body.token, 4096);
  if (!token || !(await verifyTurnstile(env, token, request.headers.get('CF-Connecting-IP')))) {
    return json(403, { error: 'Could not verify you are human, please try again.' });
  }

  const page = clip(body.page, 200);
  try {
    if (body.kind === 'signup') {
      const email = clip(body.email, 254);
      const name = clip(body.name, 100);
      if (!EMAIL.test(email)) return json(400, { error: 'Please enter a valid email address.' });
      try {
        if (!env.HUBSPOT_TOKEN) throw new Error('HUBSPOT_TOKEN not set');
        await addToHubSpot(env, email, name);
      } catch (err) {
        // Never lose a signup: fall back to an email
        console.error('contact: hubspot failed, emailing instead', (err as Error).message);
        await sendMail(env, 'Newsletter signup (goodszilla.ca)', [['Name', name], ['Email', email], ['Page', page]], { address: email, name });
      }
      return json(200, { ok: true });
    }

    if (body.kind === 'contact') {
      const fields = (Array.isArray(body.fields) ? body.fields : [])
        .slice(0, 10)
        .map((f) => ({ label: clip(f?.label, 100), value: clip(f?.value, 5000), email: f?.email === true }))
        .filter((f) => f.label);
      const replyEmail = fields.find((f) => f.email && EMAIL.test(f.value))?.value;
      if (!replyEmail) return json(400, { error: 'Please enter a valid email address.' });
      const form = clip(body.form, 100) || 'Contact form';
      const name = fields.filter((f) => /name/i.test(f.label) && !f.email).map((f) => f.value).join(' ');
      await sendMail(
        env,
        `${form}: ${name || replyEmail} (goodszilla.ca)`,
        [...fields.map((f): [string, string] => [f.label, f.value]), ['Page', page]],
        { address: replyEmail, name },
      );
      return json(200, { ok: true });
    }
  } catch (err) {
    console.error('contact: send failed', (err as Error).message);
    return json(502, { error: 'Sending failed, please try again or email info@goodszilla.ca.' });
  }

  return json(400, { error: 'Bad request.' });
}
