// Takes over the Divi contact and newsletter forms: WordPress handled them before, now /api/contact does

declare global {
  interface Window {
    turnstile?: {
      render: (el: HTMLElement, opts: Record<string, unknown>) => string;
      remove: (id: string) => void;
    };
  }
}

// Cloudflare's always-pass test key keeps local dev working; production sets the real one at build time
const SITE_KEY = import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || '1x00000000000000000000AA';
const ENDPOINT = '/api/contact';

let turnstileScript: Promise<void> | undefined;
function loadTurnstile() {
  turnstileScript ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('captcha script failed'));
    document.head.append(s);
  });
  return turnstileScript;
}

// One invisible widget per form, started when the visitor first touches the form; tokens are single use
const pending = new WeakMap<HTMLFormElement, { token: Promise<string>; id?: string; box: HTMLElement }>();
function tokenFor(form: HTMLFormElement) {
  let entry = pending.get(form);
  if (!entry) {
    const box = document.createElement('div');
    box.className = 'gz-turnstile';
    form.append(box);
    const created: { token: Promise<string>; id?: string; box: HTMLElement } = { box, token: Promise.resolve('') };
    created.token = loadTurnstile().then(
      () =>
        new Promise<string>((resolve, reject) => {
          created.id = window.turnstile!.render(box, {
            sitekey: SITE_KEY,
            appearance: 'interaction-only',
            callback: resolve,
            'error-callback': () => reject(new Error('captcha failed')),
          });
        }),
    );
    entry = created;
    pending.set(form, entry);
  }
  return entry.token;
}

function resetToken(form: HTMLFormElement) {
  const entry = pending.get(form);
  if (!entry) return;
  if (entry.id && window.turnstile) window.turnstile.remove(entry.id);
  entry.box.remove();
  pending.delete(form);
}

async function send(form: HTMLFormElement, payload: Record<string, unknown>) {
  try {
    const token = await tokenFor(form).catch(() => {
      throw new Error('Could not verify you are human, please try again.');
    });
    const res = await fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...payload, token, page: location.pathname }),
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new Error(data.error || 'Something went wrong, please try again.');
  } finally {
    resetToken(form);
  }
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function labelOf(field: HTMLInputElement | HTMLTextAreaElement) {
  const label = field.placeholder || document.querySelector(`label[for="${field.id}"]`)?.textContent?.trim() || field.name;
  return label.replace(/\s*\*$/, '');
}

async function submitContact(form: HTMLFormElement) {
  const module = form.closest('.et_pb_contact_form_container');
  const message = module?.querySelector<HTMLElement>('.et-pb-contact-message');
  const fields = [...form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('input.input, textarea.input')];
  const missing: string[] = [];
  for (const f of fields) {
    const value = f.value.trim();
    const bad = (f.dataset.required_mark === 'required' && !value) || (f.dataset.field_type === 'email' && value && !EMAIL.test(value));
    f.classList.toggle('et_contact_error', !!bad);
    if (bad) missing.push(labelOf(f));
  }
  if (missing.length) {
    if (message) message.innerHTML = `<p>Please, fill in the following fields:</p><ul>${missing.map((m) => `<li>${escapeHtml(m)}</li>`).join('')}</ul>`;
    return;
  }
  // Popups name the form by their heading ("Get The Guide"), the contact page form is the default
  const title = form.closest('[id^="dnxte_popup_"]')?.querySelector('h1, h2, h3, h4')?.textContent?.trim() || 'Contact form';
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (button) button.disabled = true;
  try {
    await send(form, { kind: 'contact', form: title, fields: fields.map((f) => ({ label: labelOf(f), value: f.value.trim(), email: f.dataset.field_type === 'email' })) });
    form.style.display = 'none';
    if (message) message.innerHTML = '<p>Thanks for contacting us</p>';
  } catch (err) {
    if (message) message.innerHTML = `<p>${escapeHtml((err as Error).message)}</p>`;
  } finally {
    if (button) button.disabled = false;
  }
}

async function submitSignup(form: HTMLFormElement) {
  const error = form.querySelector<HTMLElement>('.et_pb_newsletter_error');
  const success = form.querySelector<HTMLElement>('.et_pb_newsletter_success');
  const fieldsBox = form.querySelector<HTMLElement>('.et_pb_newsletter_fields');
  const name = form.querySelector<HTMLInputElement>('[name="et_pb_signup_firstname"]')?.value.trim() ?? '';
  const email = form.querySelector<HTMLInputElement>('[name="et_pb_signup_email"]')?.value.trim() ?? '';
  const showError = (text: string) => {
    if (!error) return;
    error.textContent = text;
    error.style.display = 'block';
  };
  if (!EMAIL.test(email)) return showError('Please enter a valid email address.');
  if (error) error.style.display = 'none';
  form.classList.add('et_pb_newsletter_processing');
  try {
    await send(form, { kind: 'signup', name, email });
    if (fieldsBox) fieldsBox.style.display = 'none';
    if (success) success.style.display = 'block';
  } catch (err) {
    showError((err as Error).message);
  } finally {
    form.classList.remove('et_pb_newsletter_processing');
  }
}

function escapeHtml(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function handle(form: HTMLFormElement) {
  if (form.closest('.et_pb_newsletter')) void submitSignup(form);
  else if (form.classList.contains('et_pb_contact_form')) void submitContact(form);
}

const isOurs = (form: HTMLFormElement | null | undefined): form is HTMLFormElement =>
  !!form && (form.classList.contains('et_pb_contact_form') || !!form.closest('.et_pb_newsletter'));

// Capture phase runs before Divi's jQuery handlers, which would post to WordPress
document.addEventListener(
  'submit',
  (e) => {
    const form = e.target as HTMLFormElement;
    if (!isOurs(form)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    handle(form);
  },
  true,
);

document.addEventListener(
  'click',
  (e) => {
    const button = (e.target as Element).closest?.('.et_pb_newsletter_button, .et_pb_contact_submit');
    const form = button?.closest('form');
    if (!isOurs(form)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    handle(form);
  },
  true,
);

// Start the captcha early so submitting feels instant
document.addEventListener('focusin', (e) => {
  const form = (e.target as Element).closest?.('form');
  if (isOurs(form)) void tokenFor(form).catch(() => {});
});

export {};
