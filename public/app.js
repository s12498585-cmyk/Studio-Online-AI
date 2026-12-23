"use strict";
const $ = (id) => document.getElementById(id);
const mobile = !!window.Capacitor?.isNativePlatform?.();
let base = "",
  secret = "",
  busy = false,
  threads = [],
  current = [],
  cid = "",
  settings = {},
  prefix = "",
  epoch = 0;
function tab(id) {
  for (const section of document.querySelectorAll("main section"))
    section.hidden = section.id !== id;
  for (const b of document.querySelectorAll("nav button"))
    b.classList.toggle("chosen", b.dataset.tab === id);
  window.scrollTo(0, 0);
}
document
  .querySelectorAll("[data-tab]")
  .forEach((b) => (b.onclick = () => tab(b.dataset.tab)));
function read(k, d) {
  try {
    return JSON.parse(localStorage.getItem(prefix + k)) ?? d;
  } catch {
    return d;
  }
}
function store(k, v) {
  try {
    localStorage.setItem(prefix + k, JSON.stringify(v));
  } catch {
    $("status").textContent = "Could not save locally. Check browser storage.";
  }
}
function serverOrigin() {
  const address = $("host").value.trim();
  let u;
  try { u = new URL(address); } catch {}
  if (!u || u.protocol !== "https:" || u.username || u.password ||
      u.pathname !== "/" || u.search || u.hash)
    throw Error("Enter the full HTTPS server address without a path or query.");
  return u.origin;
}

async function request(origin, path, data, key) {
  const url = origin + "/api/" + path;
  const headers = { "Content-Type": "application/json" };
  if (key) headers.Authorization = "Bearer " + key;
  const http = mobile && window.Capacitor.Plugins?.CapacitorHttp;
  let status, result;
  if (http?.request) {
    // Use Android's HTTP stack. Never forward a key through a redirect.
    try {
      const reply = await http.request({
        url, method: "POST", headers, data, disableRedirects: true,
        connectTimeout: 15000, readTimeout: 45000,
      });
      status = reply.status;
      result = reply.data;
    } catch {
      throw new TypeError("Cannot reach Studio. Check your connection and confirm the server is running.");
    }
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      const response = await fetch(url, {
        method: "POST", headers, body: JSON.stringify(data),
        cache: "no-store", redirect: "error", signal: controller.signal,
      });
      status = response.status;
      result = await response.text();
    } catch {
      throw new TypeError("Cannot reach Studio. Check your connection and confirm the server is running.");
    } finally {
      clearTimeout(timer);
    }
  }
  if (typeof result === "string" && result.trim()) {
    try { result = JSON.parse(result); } catch { result = false; }
  }
  if (status >= 300 && status < 400)
    throw Error("Server redirected the request. For Codespaces, check that port 7860 is public.");
  if (mobile && status === 401 && (result == null || result === "")) {
    if (path === "check" && !key) return {status, result: {}};
    throw Error("Access denied (HTTP 401). Check the Studio key and server access.");
  }
  if (!result || typeof result !== "object" || Array.isArray(result) ||
      (status >= 400 && typeof result.error !== "string"))
    throw Error("No Studio response (HTTP " + status + "). Check the address and port visibility.");
  return { status, result };
}

async function api(path, data) {
  const {status, result} = await request(base, path, data, secret);
  if (status < 200 || status >= 300 || result.error)
    throw Error(result.error || "Studio returned HTTP " + status);
  if (path === "check" && result.ready !== true)
    throw Error("This address did not return a Studio login response.");
  return result;
}
async function job(data, status) {
  const token = epoch;
  const { job } = await api("start", data);
  for (let n = 0; n < 1200; n++) {
    if (token !== epoch) throw Error("Locked.");
    status.textContent =
      "Working on your server · " +
      n * 2 +
      "s · First load may take several minutes";
    await new Promise((resolve) => setTimeout(resolve, 2000));
    if (token !== epoch) throw Error("Locked.");
    let res;
    for (let attempt = 0; ; attempt++) {
      if (token !== epoch) throw Error("Locked.");
      try {
        res = await api("result", { job });
        break;
      } catch (e) {
        if (attempt >= 4 || !(e instanceof TypeError || e.name === "TimeoutError" || /HTTP (404|502|503|504)/.test(e.message))) throw e;
        status.textContent = "Reconnecting to your server…";
        await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)));
      }
    }
    if (token !== epoch) throw Error("Locked.");
    if (!res.waiting) return res;
  }
  throw Error("Timed out. Check the server before retrying.");
}
const welcome = $("welcome"),
  log = $("history");
function bubble(role, text) {
  const div = document.createElement("div");
  div.className = "bubble " + role;
  div.textContent = text;
  log.append(div);
  log.scrollTop = log.scrollHeight;
  return div;
}
function paintChat() {
  log.replaceChildren();
  if (!current.length) log.append(welcome);
  for (const m of current) bubble(m.role, m.content);
  $("status").textContent =
    $("model").value === "mini"
      ? "Mini · Single questions · Practice model"
      : "Private server · Check important replies";
}
function fresh() {
  current = [];
  cid = "";
  $("question").value = "";
  paintChat();
}
$("hostBox").hidden = !mobile;
$("host").value = read("studio-url", "");
async function studioManifest(origin) {
  const url = origin + "/manifest.webmanifest";
  const http = window.Capacitor?.Plugins?.CapacitorHttp;
  try {
    let info;
    if (http?.request) {
      const r = await http.request({url, method: "GET", disableRedirects: true,
        connectTimeout: 10000, readTimeout: 15000});
      if (r.status !== 200) return false;
      info = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
    } else {
      const r = await fetch(url, {redirect: "error", credentials: "omit",
        signal: AbortSignal.timeout(15000)});
      if (!r.ok) return false;
      info = await r.json();
    }
    return info?.name === "Studio Online" && info.short_name === "Studio" &&
      info.start_url === "./" && info.display === "standalone";
  } catch { return false; }
}
function connecting(active) {
  for (const field of $("login").elements) field.disabled = active;
}
if (mobile) {
  $("host").required = true;
  $("host").oninput = () => {
    $("key").value = "";
    $("gateError").textContent = "";
  };
  const test = document.createElement("button");
  test.type = "button";
  test.textContent = "Test server";
  $("hostBox").after(test);
  test.onclick = async () => {
    connecting(true);
    $("gateError").textContent = "Testing without your key…";
    try {
      const origin = serverOrigin();
      const {status, result} = await request(origin, "check", {}, "");
      $("gateError").textContent =
        status === 401 && (result.error === "Check your private server key." ||
          (!result.error && await studioManifest(origin)))
          ? "Studio is reachable. Enter your private key and tap Connect."
          : "Unexpected login response. Verify the server address and public port before entering a key.";
    } catch (e) {
      $("gateError").textContent = e.message;
    } finally {
      connecting(false);
    }
  };
}
$("gate").oncancel = (e) => e.preventDefault();
$("gate").showModal();
$("login").onsubmit = async (e) => {
  e.preventDefault();
  $("gateError").textContent = "Connecting…";
  try {
    connecting(true);
    if (mobile) base = serverOrigin();
    secret = $("key").value.trim();
    if (!secret) throw Error("Enter your private access key.");
    await api("check", {});
    if (mobile) {
      prefix = "";
      store("studio-url", base);
    }
    $("key").value = "";
    prefix = "studio-v2:" + base + ":";
    settings = read("prefs", {
      remember: true,
      language: "en-IN",
      memory: "",
      speak: false,
    });
    threads = settings.remember ? read("history", []) : [];
    fresh();
    $("gateError").textContent = "";
    $("gate").close();
  } catch (e) {
    secret = "";
    $("gateError").textContent =
      e.message;
  } finally {
    connecting(false);
  }
};
$("clear").onclick = fresh;
$("model").onchange = () => {
  $("status").textContent =
    $("model").value === "mini"
      ? "Mini · Single questions · Practice model"
      : "Private server · Check important replies";
};
for (const prompt of [
  "Why is the sky blue?",
  "Write a poem",
  "कहानी सुनाओ",
  "Tell me a joke",
]) {
  const b = document.createElement("button");
  b.textContent = prompt;
  b.onclick = () => {
    $("question").value = prompt;
    $("message").requestSubmit();
  };
  $("ideas").append(b);
}
for (const b of document.querySelectorAll(".close"))
  b.onclick = () => b.closest("dialog").close();
$("about").onclick = () => {
  for (const k of ["language", "memory"]) $(k).value = settings[k];
  for (const k of ["remember", "speak"]) $(k).checked = settings[k];
  $("guide").showModal();
};
$("apply").onclick = () => {
  if (
    !$("remember").checked &&
    threads.length &&
    !confirm("Delete saved chats from this device?")
  )
    return;
  settings = {
    language: $("language").value,
    memory: $("memory").value,
    remember: $("remember").checked,
    speak: $("speak").checked,
  };
  store("prefs", settings);
  if (!settings.remember) {
    threads = [];
    store("history", []);
  }
  $("guide").close();
};
$("lock").onclick = () => {
  epoch++;
  secret = "";
  window.speechSynthesis?.cancel();
  location.reload();
};
$("past").onclick = () => {
  $("sessions").replaceChildren();
  if (!threads.length) $("sessions").textContent = "No saved conversations.";
  for (const t of threads) {
    const b = document.createElement("button");
    b.textContent = t.title;
    b.onclick = () => {
      current = t.turns.slice();
      cid = t.id;
      $("model").value = t.model;
      paintChat();
      $("drawer").close();
    };
    $("sessions").append(b);
  }
  $("drawer").showModal();
};
$("erase").onclick = () => {
  if (confirm("Erase all chats on this device?")) {
    threads = [];
    store("history", []);
    fresh();
    $("drawer").close();
  }
};
$("mic").onclick = () => {
  const R = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!R || mobile) {
    $("question").focus();
    $("status").textContent = "Tap the microphone on your keyboard to dictate.";
    return;
  }
  if (
    !confirm(
      "Speech recognition may send audio to your browser provider. Continue?",
    )
  )
    return;
  const r = new R();
  r.lang = settings.language;
  r.onresult = (e) => {
    $("question").value = e.results[0][0].transcript.slice(0, 1000);
    $("status").textContent = "Review your words before sending.";
  };
  r.onerror = () =>
    ($("status").textContent = "Mic unavailable. Try keyboard dictation.");
  r.start();
  $("status").textContent = "Listening…";
};
$("question").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $("message").requestSubmit();
  }
};
$("message").onsubmit = async (e) => {
  e.preventDefault();
  const q = $("question").value.trim();
  if (!q || busy) return;
  busy = true;
  const model = $("model").value;
  for (const id of ["clear", "send", "model", "past"]) $(id).disabled = true;
  welcome.remove();
  $("question").value = "";
  bubble("user", q);
  const out = bubble("assistant", "…");
  try {
    const match = q.match(/^(?:\/image|(?:generate|create|draw) (?:an? )?(?:picture|image)(?: of)?)\s+(.+)$/is);
    if (match) {
      const prompt = match[1].trim();
      const { image } = await job({kind: "create", prompt, mode: $("imageMode").value, ratio: $("ratio").value}, $("status"));
      const img = new Image();
      img.alt = prompt;
      img.src = "data:image/png;base64," + image;
      await img.decode();
      img.style.maxWidth = "100%";
      const save = document.createElement("a");
      save.href = img.src;
      save.download = "studio.png";
      save.textContent = "Save PNG";
      out.replaceChildren(img, document.createElement("br"), save);
      $("status").textContent = "Save your image before leaving this chat.";
      return;
    }
    const { text } = await job(
      {
        kind: "chat",
        model,
        prompt: q,
        history:
          model === "mini"
            ? []
            : current
                .slice(-6)
                .map((m) => ({ ...m, content: m.content.slice(0, 2500) })),
        memory: model === "mini" ? "" : settings.memory,
      },
      $("status"),
    );
    if (!text) throw Error("No reply returned.");
    out.textContent = text;
    current = [
      ...current,
      { role: "user", content: q },
      { role: "assistant", content: text },
    ].slice(-40);
    $("status").textContent =
      "Ready · " +
      (model === "mini" ? "Practice model" : "Check important replies");
    if (settings.remember) {
      cid = cid || crypto.randomUUID();
      threads = [
        {
          id: cid,
          model,
          title: current[0].content.slice(0, 70),
          turns: current,
        },
        ...threads.filter((t) => t.id !== cid),
      ].slice(0, 25);
      store("history", threads);
    }
    if (settings.speak && window.speechSynthesis) {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = settings.language;
      speechSynthesis.cancel();
      speechSynthesis.speak(u);
    }
  } catch (e) {
    out.textContent = e.message;
    $("status").textContent = "Message failed. Try again.";
    if (!$("question").value) $("question").value = q;
  } finally {
    busy = false;
    for (const id of ["clear", "send", "model", "past"]) $(id).disabled = false;
    log.scrollTop = log.scrollHeight;
  }
};
