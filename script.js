const UNLOCK_AT = new Date("2027-12-31T23:59:59");
const CAPSULE_UNLOCK_ISO = "2027-12-31T23:59:59+02:00";
const capsuleKeys = ["prayers", "wishes", "goals", "future"];
let supabaseClient = null;
let currentUser = null;
let isSignupMode = false;
let journalEntries = [];

function configuredSupabase() {
  return window.SUPABASE_URL &&
    window.SUPABASE_ANON_KEY &&
    !window.SUPABASE_URL.includes("PASTE_YOUR") &&
    !window.SUPABASE_ANON_KEY.includes("PASTE_YOUR") &&
    window.supabase?.createClient;
}

function isUnlocked() { return new Date() >= UNLOCK_AT; }

function updateCountdown() {
  const output = document.getElementById("countdown");
  if (isUnlocked()) {
    output.textContent = "Your time capsule has bloomed ♡";
    capsuleKeys.forEach(key => {
      const label = document.getElementById(`${key}-lock`);
      if (label) label.textContent = "Unlocked — open";
    });
    renderRevelation();
    return;
  }
  const distance = UNLOCK_AT.getTime() - Date.now();
  const days = Math.floor(distance / (1000 * 60 * 60 * 24));
  const hours = Math.floor((distance / (1000 * 60 * 60)) % 24);
  const minutes = Math.floor((distance / (1000 * 60)) % 60);
  const seconds = Math.floor((distance / 1000) % 60);
  output.textContent = `${days} days · ${hours} hours · ${minutes} minutes · ${seconds} seconds`;
}

function showPage(page) {
  document.querySelectorAll(".page").forEach(section => section.classList.remove("active-page"));
  const target = document.getElementById(`${page}-page`);
  if (target) target.classList.add("active-page");
  document.querySelectorAll(".nav-link").forEach(button => button.classList.toggle("active", button.dataset.page === page));
  if (page === "revelation") renderRevelation();
}
document.querySelectorAll("[data-page]").forEach(button => button.addEventListener("click", () => showPage(button.dataset.page)));

const authDialog = document.getElementById("auth-dialog");
const authOpen = document.getElementById("auth-open");
const authForm = document.getElementById("auth-form");
const authMessage = document.getElementById("auth-message");
const authSwitch = document.getElementById("auth-switch");

function showAuthMessage(message, error = false) {
  authMessage.textContent = message;
  authMessage.style.color = error ? "#b24d61" : "#718563";
}
function setAuthUI(user) {
  currentUser = user || null;
  document.getElementById("auth-label").textContent = user ? "My Private Space · Sign out" : "Sign in / Sign up";
  if (user) {
    authOpen.onclick = async () => {
      const { error } = await supabaseClient.auth.signOut();
      if (error) alert(error.message);
    };
  } else {
    authOpen.onclick = () => {
      authDialog.showModal();
      showAuthMessage("");
    };
  }
  document.getElementById("auth-title").textContent = isSignupMode ? "Create your account ♡" : "Welcome back ♡";
  document.getElementById("auth-description").textContent = isSignupMode
    ? "Create a private account for your personal garden."
    : "Sign in to access your personal time capsule.";
  document.getElementById("auth-submit").textContent = isSignupMode ? "Create account" : "Sign in";
  authSwitch.textContent = isSignupMode ? "Already have an account? Sign in" : "New here? Create an account";
  authForm.querySelector("#auth-password").autocomplete = isSignupMode ? "new-password" : "current-password";
}
authSwitch.addEventListener("click", () => { isSignupMode = !isSignupMode; setAuthUI(currentUser); showAuthMessage(""); });

authForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!supabaseClient) return showAuthMessage("Supabase isn't configured yet. Add your project URL and anon key to config.js.", true);
  const email = document.getElementById("auth-email").value.trim();
  const password = document.getElementById("auth-password").value;
  document.getElementById("auth-submit").disabled = true;
  showAuthMessage(isSignupMode ? "Creating your account…" : "Signing in…");
  try {
    const result = isSignupMode
      ? await supabaseClient.auth.signUp({ email, password })
      : await supabaseClient.auth.signInWithPassword({ email, password });
    if (result.error) throw result.error;
    if (isSignupMode && !result.data.session) {
      showAuthMessage("Account created! Check your email to confirm, then sign in.");
    } else {
      authDialog.close();
      showAuthMessage("");
      await loadJournalFromCloud();
    }
  } catch (error) {
    showAuthMessage(error.message || "Authentication failed.", true);
  } finally {
    document.getElementById("auth-submit").disabled = false;
  }
});

async function initSupabase() {
  if (!configuredSupabase()) {
    setAuthUI(null);
    showAuthMessage("Supabase setup needed: configure config.js after creating your project.");
    return;
  }
  supabaseClient = window.supabase.createClient(window.SUPABASE_URL, window.SUPABASE_ANON_KEY);
  const { data: { session } } = await supabaseClient.auth.getSession();
  setAuthUI(session?.user || null);
  supabaseClient.auth.onAuthStateChange((_event, sessionNow) => {
    setAuthUI(sessionNow?.user || null);
    if (sessionNow?.user) setTimeout(() => loadJournalFromCloud(), 0);
    else { journalEntries = []; renderJournal(); }
  });
  if (session?.user) await loadJournalFromCloud();
}

capsuleKeys.forEach(key => {
  const textarea = document.getElementById(`${key}-entry`);
  // Draft is kept locally until the user seals it. Once sealed, the server won't
  // permit reads until the unlock date, and there are no update/delete policies.
  const draft = localStorage.getItem(`capsule-draft-${key}`);
  if (draft) textarea.value = draft;
  textarea.addEventListener("input", () => localStorage.setItem(`capsule-draft-${key}`, textarea.value));
  document.querySelector(`[data-save="${key}"]`).addEventListener("click", async () => {
    if (!supabaseClient || !currentUser) {
      document.getElementById(`${key}-status`).textContent = "Please configure Supabase and sign in before sealing your capsule.";
      authDialog.showModal();
      return;
    }
    const content = textarea.value.trim();
    if (!content) {
      document.getElementById(`${key}-status`).textContent = "Write your entry first, then seal it. ♡";
      return;
    }
    const status = document.getElementById(`${key}-status`);
    status.textContent = "Sealing your entry…";
    const { error } = await supabaseClient.from("capsule_entries").insert({
      user_id: currentUser.id,
      entry_type: key,
      content,
      unlock_at: CAPSULE_UNLOCK_ISO,
      sealed_at: new Date().toISOString()
    });
    if (error) {
      status.textContent = error.code === "23505"
        ? "This section has already been sealed. It cannot be changed before unlock day."
        : `Could not seal entry: ${error.message}`;
      return;
    }
    localStorage.removeItem(`capsule-draft-${key}`);
    textarea.value = "";
    textarea.disabled = true;
    document.querySelector(`[data-save="${key}"]`).disabled = true;
    status.textContent = "Sealed securely in your private time capsule ♡";
    document.getElementById(`${key}-lock`).textContent = "Sealed until 31 Dec 2027";
  });
});

const journalStoreKey = "capsule-journal-drafts";
function renderJournal() {
  const holder = document.getElementById("journal-entries");
  holder.innerHTML = "";
  if (!journalEntries.length) {
    holder.innerHTML = '<div class="entry-card"><p>Your journal is waiting for its first little bloom. ✿</p></div>';
    return;
  }
  [...journalEntries].sort((a,b) => b.date.localeCompare(a.date)).forEach(entry => {
    const card = document.createElement("article"); card.className = "entry-card";
    const heading = document.createElement("h3"); heading.textContent = entry.type;
    const meta = document.createElement("div"); meta.className = "entry-meta"; meta.textContent = entry.date;
    const content = document.createElement("p"); content.textContent = entry.text;
    card.append(heading, meta, content); holder.appendChild(card);
  });
}
async function loadJournalFromCloud() {
  if (!supabaseClient || !currentUser) return;
  const { data, error } = await supabaseClient.from("growth_journal").select("id,entry_date,entry_type,content,created_at").order("entry_date", { ascending: false });
  if (error) {
    console.warn("Could not load journal from Supabase:", error.message);
    return;
  }
  journalEntries = (data || []).map(row => ({ id: row.id, date: row.entry_date, type: row.entry_type, text: row.content }));
  renderJournal();
}

document.getElementById("journal-date").value = new Date().toISOString().slice(0, 10);
document.getElementById("add-journal").addEventListener("click", async () => {
  const date = document.getElementById("journal-date").value;
  const type = document.getElementById("journal-type").value;
  const content = document.getElementById("journal-text").value.trim();
  if (!date || !content) return alert("Please add a date and a little reflection first. ♡");
  if (!supabaseClient || !currentUser) {
    alert("Please configure Supabase and sign in to save journal entries privately.");
    authDialog.showModal(); return;
  }
  const { error } = await supabaseClient.from("growth_journal").insert({
    user_id: currentUser.id, entry_date: date, entry_type: type, content
  });
  if (error) { alert(`Could not save journal entry: ${error.message}`); return; }
  document.getElementById("journal-text").value = "";
  await loadJournalFromCloud();
});

async function renderRevelation() {
  const container = document.getElementById("revelation-content");
  if (!isUnlocked()) {
    container.innerHTML = '<span class="big-lock">🔒</span><h2>Your time capsule is still sleeping</h2><p>Come back on 31 December 2027 to read your sealed prayers, wishes, goals, and letter.</p>';
    return;
  }
  if (!supabaseClient || !currentUser) {
    container.innerHTML = '<span class="big-lock">♙</span><h2>Sign in to open your garden</h2><p>Your time capsule can be read after the unlock date once you sign in.</p>';
    return;
  }
  container.innerHTML = "<p>Opening your garden…</p>";
  const { data, error } = await supabaseClient.from("capsule_entries").select("entry_type,content,sealed_at");
  if (error) {
    container.innerHTML = `<h2>We couldn't open your capsule</h2><p>${error.message}</p>`;
    return;
  }
  container.innerHTML = "";
  const title = document.createElement("h2"); title.textContent = "Your garden has bloomed ♡"; container.appendChild(title);
  const labels = { prayers:"My Prayers", wishes:"My Wishes", goals:"My Goals", future:"My Letter to Future Self" };
  (data || []).forEach(entry => {
    const card = document.createElement("article"); card.className = "entry-card";
    const h = document.createElement("h3"); h.textContent = labels[entry.entry_type] || entry.entry_type;
    const p = document.createElement("p"); p.textContent = entry.content;
    card.append(h,p); container.appendChild(card);
  });
  const journalTitle = document.createElement("h2"); journalTitle.textContent = "Your growth journal"; container.appendChild(journalTitle);
  journalEntries.forEach(entry => {
    const card = document.createElement("article"); card.className = "entry-card";
    const h = document.createElement("h3"); h.textContent = `${entry.type} · ${entry.date}`;
    const p = document.createElement("p"); p.textContent = entry.text;
    card.append(h,p); container.appendChild(card);
  });
}

renderJournal();
initSupabase();
updateCountdown();
setInterval(updateCountdown, 1000);
