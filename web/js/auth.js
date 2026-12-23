// Authentication. Local mode has no login. Supabase mode uses email + password accounts created by an
// administrator (public sign-up disabled in Supabase), with password reset and invitation links.

import { h, clear } from "./core/dom.js";
import { networkCanvas } from "./core/network.js";

// Official npm build kept in the repository: the page that handles the session runs no code from other servers.
const SUPABASE_JS = "js/vendor/supabase-js-2.120.0.js";

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.onload = resolve;
    el.onerror = () => reject(new Error("No se pudo cargar el módulo de acceso. Recarga la página."));
    document.head.append(el);
  });
}

/** Token of an invitation link made in Accesos ("#invite=…"), or null. */
export const inviteToken = (hash) => (hash.startsWith("#invite=") ? new URLSearchParams(hash.slice(1)).get("invite") : null);

export async function initAuth() {
  const cfg = window.TRI_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return { mode: "local", user: null };

  // Invitation and recovery links arrive as "#access_token=…&type=invite|recovery".
  const invite = inviteToken(location.hash);
  const authHash = new URLSearchParams(location.hash.startsWith("#/") ? "" : location.hash.slice(1));
  const mustSetPassword = ["invite", "recovery"].includes(authHash.get("type"));

  await loadScript(SUPABASE_JS);
  const { createClient } = window.supabase;
  const client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  const { data } = await client.auth.getSession();
  if (authHash.has("access_token") || authHash.has("error")) history.replaceState(null, "", location.pathname + "#/");
  // Fixed text: anyone can write a link with their own message in the address.
  if (authHash.has("error")) sessionStorage.setItem("tri_auth_error", "El enlace no es válido o ha caducado. Pide uno nuevo.");
  return { mode: "supabase", client, user: data.session?.user ?? null, mustSetPassword, invite };
}

export function signOut(auth) {
  if (auth.mode !== "supabase") return;
  auth.client.auth.signOut().finally(() => location.reload());
}

function authCard(title, subtitle, form) {
  return h("main", { class: "auth" }, networkCanvas({ className: "net auth-net", density: .5, link: 150, max: 70 }),
    h("div", { class: "auth-card" },
      h("div", { class: "brand-mark" }, h("img", { class: "brand-logo", src: document.documentElement.getAttribute("data-theme") === "light" ? "img/tplink-logo-light.png" : "img/tplink-logo-dark.png", alt: "TP-Link", width: 640, height: 241 }), h("span", { class: "brand-sub" }, "Retail Intelligence")),
      h("h1", {}, title),
      subtitle && h("p", { class: "muted" }, subtitle),
      form));
}

function message(el, text, kind = "error") {
  clear(el);
  if (text) el.append(h("p", { class: `notice ${kind}`, role: "alert" }, text));
}

const ERR_ES = {
  "Invalid login credentials": "Email o contraseña incorrectos.",
  "Email not confirmed": "Tu email aún no está confirmado. Revisa la invitación que recibiste.",
};

/** Renders the login screen and resolves when the user is signed in. */
export function showLogin(root, auth) {
  return new Promise((resolve) => {
    const msg = h("div");
    const email = h("input", { type: "email", name: "email", autocomplete: "username", required: true, placeholder: "nombre@empresa.com" });
    const password = h("input", { type: "password", name: "password", autocomplete: "current-password", required: true });
    const submit = h("button", { type: "submit", class: "btn primary" }, "Entrar");
    const form = h("form", {
      class: "auth-form",
      onsubmit: async (e) => {
        e.preventDefault();
        submit.disabled = true;
        message(msg, "");
        const { data, error } = await auth.client.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
        submit.disabled = false;
        if (error) return message(msg, ERR_ES[error.message] || error.message);
        auth.user = data.user;
        resolve(auth);
      },
    },
    h("label", {}, "Email", email),
    h("label", {}, "Contraseña", password),
    msg, submit,
    h("button", {
      type: "button", class: "btn link",
      onclick: async () => {
        if (!email.value.trim()) return message(msg, "Escribe tu email y vuelve a pulsar.");
        const { error } = await auth.client.auth.resetPasswordForEmail(email.value.trim(), { redirectTo: location.origin + location.pathname });
        message(msg, error ? error.message : "Si el email tiene cuenta, recibirás un enlace para crear una contraseña nueva.", error ? "error" : "ok");
      },
    }, "¿Has olvidado la contraseña?"),
    h("p", { class: "muted small" }, "El acceso es solo por invitación. Pide una cuenta al administrador de TRI."));
    const pending = sessionStorage.getItem("tri_auth_error");
    if (pending) { sessionStorage.removeItem("tri_auth_error"); message(msg, pending); }
    clear(root).append(authCard("Iniciar sesión", null, form));
    email.focus();
  });
}

/** After an invitation or recovery link: the user chooses a password. With an invitation made in Accesos the token is
 *  spent only when the form is sent: opening the link (or a mail scanner doing it) does not use it up. */
export function showSetPassword(root, auth) {
  return new Promise((resolve) => {
    const msg = h("div");
    const p1 = h("input", { type: "password", autocomplete: "new-password", required: true, minlength: 8 });
    const p2 = h("input", { type: "password", autocomplete: "new-password", required: true, minlength: 8 });
    const submit = h("button", { type: "submit", class: "btn primary" }, "Guardar y entrar");
    const form = h("form", {
      class: "auth-form",
      onsubmit: async (e) => {
        e.preventDefault();
        if (p1.value.length < 8) return message(msg, "Usa al menos 8 caracteres.");
        if (p1.value !== p2.value) return message(msg, "Las contraseñas no coinciden.");
        submit.disabled = true;
        try {
          if (auth.invite) {
            const { data, error } = await auth.client.auth.verifyOtp({ token_hash: auth.invite, type: "invite" });
            if (error) return message(msg, "La invitación ha caducado o ya se ha usado. Pide otra al administrador de TRI.");
            auth.user = data.user;
            auth.invite = null;   // spent: if the password is refused, only that part is tried again
            history.replaceState(null, "", `${location.pathname}#/`);
          }
          const { error } = await auth.client.auth.updateUser({ password: p1.value });
          if (error) return message(msg, error.message);
        } finally { submit.disabled = false; }
        auth.mustSetPassword = false;
        resolve(auth);
      },
    },
    h("label", {}, "Contraseña nueva", p1),
    h("label", {}, "Repite la contraseña", p2),
    msg, submit);
    clear(root).append(authCard("Crea tu contraseña", auth.invite ? "Te han invitado a TRI. Tu usuario es el email al que te enviaron el enlace." : auth.user?.email, form));
    p1.focus();
  });
}
