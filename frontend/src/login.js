// Operator sign-in. Checks the API first (Supabase, then the server's operator list). If the API
// cannot be reached (e.g. the free Render instance is asleep), the known operators can still sign in
// with an offline check of sha256("email:password"). This is a screen gate for the dashboard only;
// the backend never controls hardware.
import { api } from "./api.js";
import { esc, icon } from "./ui.js";

const LS_SESSION = "tg-auth-session";

const OFFLINE_OPERATORS = {
  "270c8ccde7f9db07ffc5da1ae1d00776c49da916ff78ef720a0c0a58803c3d71": { name: "Maya Okafor", initials: "MO", role: "Facility Engineer", facility: "DC-01" },
  "40068da01b2c64b810f0ca2d380c56b1e9653c2afa9db0fbc4f16765cd00a841": { name: "System Admin", initials: "SA", role: "Operations Lead", facility: "DC-01" },
};

export function getSession() {
  try {
    const s = JSON.parse(localStorage.getItem(LS_SESSION) || "null");
    return s && s.user ? s : null;
  } catch {
    return null;
  }
}

export function signOut() {
  localStorage.removeItem(LS_SESSION);
}

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function authenticate(email, password) {
  try {
    const res = await api.login(email, password);
    return { user: res.user, token: res.token ?? null, provider: res.provider ?? "api" };
  } catch (err) {
    if (err.status === 401) throw new Error("Invalid operator credentials.");
    if (err.status && err.status !== 0) throw new Error(err.message || "Sign-in failed.");
    // API unreachable: offline check against the known operators only.
    const user = OFFLINE_OPERATORS[await sha256(`${email.trim().toLowerCase()}:${password}`)];
    if (!user) throw new Error("Can't reach the API, and these aren't known operator credentials.");
    return { user: { ...user, email: email.trim().toLowerCase() }, token: null, provider: "offline" };
  }
}

/** Show the sign-in screen and resolve with the session once the operator signs in. */
export function showLogin() {
  return new Promise((resolve) => {
    const wrap = document.createElement("div");
    wrap.className = "fixed inset-0 z-[90] bg-ink text-paper overflow-y-auto fade-in";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-modal", "true");
    wrap.setAttribute("aria-label", "Operator sign-in");
    wrap.innerHTML = `
      <div class="absolute inset-0 tech-grid intro-grid opacity-60 pointer-events-none"></div>
      <div class="relative min-h-full grid place-items-center px-6 py-16">
        <form class="w-full max-w-md page-enter" novalidate>
          <div class="flex items-center gap-3 mb-10">
            <span class="w-7 h-7 border border-paper/60 grid place-items-center"><span class="w-3.5 h-[2px] bg-paper"></span></span>
            <span class="text-[17px] font-extrabold tracking-tight"><span>THERMO</span><span class="text-electric">GUARD</span></span>
          </div>
          <div class="flex items-center gap-2 font-mono text-[11px] tracking-[0.25em] uppercase text-steel"><span class="mark-sq"></span>Operator access</div>
          <h1 class="mt-4 font-extrabold uppercase leading-[0.94] tracking-[-0.035em] text-[clamp(2.2rem,6vw,3.4rem)]">
            <span class="block">Enter the</span><span class="block text-electric">control room.</span>
          </h1>
          <div class="mt-10 space-y-5">
            <label class="block">
              <span class="font-mono text-[10px] tracking-[0.25em] uppercase text-steel">Email</span>
              <input name="email" type="email" autocomplete="username" required class="mt-2 w-full bg-carbon border border-paper/15 rounded px-3.5 py-3 text-[15px] focus:outline-none focus:border-electric" />
            </label>
            <label class="block">
              <span class="font-mono text-[10px] tracking-[0.25em] uppercase text-steel">Password</span>
              <span class="mt-2 flex items-center bg-carbon border border-paper/15 rounded focus-within:border-electric">
                <input name="password" type="password" autocomplete="current-password" required class="flex-1 bg-transparent px-3.5 py-3 text-[15px] focus:outline-none" />
                <button type="button" data-toggle class="px-3 text-steel hover:text-paper" aria-label="Show password">${icon("visibility", "icon-sm")}</button>
              </span>
            </label>
            <div data-error class="hidden flex items-start gap-2 border border-crit/40 bg-crit/10 text-crit rounded px-3 py-2.5 text-[13px]" role="alert"></div>
            <button type="submit" class="w-full flex items-center justify-center gap-2 bg-electric hover:bg-cobalt text-white font-semibold rounded px-4 py-3 transition-colors">
              <span data-label>Sign in</span>${icon("arrow_forward", "icon-sm")}
            </button>
          </div>
          <p class="mt-10 font-mono text-[10px] tracking-[0.22em] uppercase text-steel">THERMOGUARD · Decision support only · no hardware control</p>
        </form>
      </div>`;
    document.body.append(wrap);
    const form = wrap.querySelector("form");
    const pw = form.elements.password;
    const err = wrap.querySelector("[data-error]");
    const label = wrap.querySelector("[data-label]");
    form.elements.email.focus();

    wrap.querySelector("[data-toggle]").addEventListener("click", (e) => {
      const show = pw.type === "password";
      pw.type = show ? "text" : "password";
      e.currentTarget.innerHTML = icon(show ? "visibility_off" : "visibility", "icon-sm");
      e.currentTarget.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });

    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const email = form.elements.email.value.trim();
      if (!email || !pw.value) {
        err.textContent = "Enter your email and password.";
        err.classList.remove("hidden");
        return;
      }
      err.classList.add("hidden");
      label.textContent = "Signing in…";
      form.querySelector("[type=submit]").disabled = true;
      try {
        const session = await authenticate(email, pw.value);
        localStorage.setItem(LS_SESSION, JSON.stringify(session));
        wrap.remove();
        resolve(session);
      } catch (ex) {
        err.innerHTML = `${icon("error", "icon-sm")}<span>${esc(ex.message)}</span>`;
        err.classList.remove("hidden");
        label.textContent = "Sign in";
        form.querySelector("[type=submit]").disabled = false;
      }
    });
  });
}
