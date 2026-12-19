import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth, onAuthStateChanged, GoogleAuthProvider,
  signInWithPopup, signInWithRedirect,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, addDoc, updateDoc, deleteDoc,
  collection, query, where, onSnapshot, arrayUnion
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

// Firebase初期化
const firebaseConfig = {
  "apiKey": "AIzaSyAZbNF0vrD3cH-FHX43PrrAP0CayrdS8WI",
  "authDomain": "calm-airship-432707-m0.firebaseapp.com",
  "projectId": "calm-airship-432707-m0",
  "storageBucket": "calm-airship-432707-m0.firebasestorage.app",
  "messagingSenderId": "804554589039",
  "appId": "1:804554589039:web:a65762c2d046815c295e9a",
  "measurementId": "G-334P2W29VL"
};
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

// Service Worker登録
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

// プリセット背景
const BG_PRESETS = [
  { id: "polaris", name: "ポラリス夜空", light: false, css: "linear-gradient(135deg, #0f172a 0%, #1e1b4b 50%, #312e81 100%)" },
  { id: "sakura", name: "夜桜ピンク", light: false, css: "linear-gradient(135deg, #3b0764 0%, #831843 55%, #be185d 100%)" },
  { id: "aurora", name: "オーロラ", light: false, css: "linear-gradient(135deg, #042f2e 0%, #115e59 45%, #1e3a8a 100%)" },
  { id: "sunset", name: "夕暮れ", light: false, css: "linear-gradient(135deg, #431407 0%, #9a3412 50%, #701a75 100%)" },
  { id: "latte", name: "カフェラテ", light: true, css: "linear-gradient(135deg, #fef3c7 0%, #fde68a 50%, #fed7aa 100%)" },
  { id: "mint", name: "ミントソーダ", light: true, css: "linear-gradient(135deg, #e0f2fe 0%, #ccfbf1 50%, #ede9fe 100%)" }
];

// アプリ状態
let currentUser = null;
let userProfile = { displayName: "ユーザー", color: "#818cf8" };
let userGroups = [];
let currentGroupId = localStorage.getItem("polaris_last_group") || null;

const today = new Date();
let viewYear = today.getFullYear();
let viewMonth = today.getMonth();
let selectedDateStr = formatDate(today);

let monthDiaries = [];
let monthEvents = [];
let unsubGroups = null;
let unsubDiaries = null;
let unsubEvents = null;
let pendingImageDataUrl = "";
let pendingShare = null;

const $ = (id) => document.getElementById(id);

function formatDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function formatYearMonth(y, mZero) {
  return `${y}-${String(mZero + 1).padStart(2, "0")}`;
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function generateInviteCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "";
  for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
  return code;
}

// 他アプリからの共有受け取り
function captureShareParams() {
  const params = new URLSearchParams(window.location.search);
  const sUrl = params.get("share_url") || "";
  const sText = params.get("share_text") || "";
  const sTitle = params.get("share_title") || "";
  if (sUrl || sText || sTitle) {
    const combined = `${sUrl} ${sText}`;
    const urlMatch = combined.match(/https?:\/\/[^\s]+/);
    const extractedUrl = urlMatch ? urlMatch[0] : "";
    const cleanText = [sTitle, sText.replace(extractedUrl, "").trim()].filter(Boolean).join("\n").trim();
    pendingShare = { url: extractedUrl, text: cleanText };
    window.history.replaceState({}, document.title, window.location.pathname);
  }
}
captureShareParams();

// ==========================================
// 1. ロック画面（パスコード＆生体認証）
// ==========================================
let enteredPin = "";

function updatePinDots() {
  document.querySelectorAll(".pin-dot").forEach((dot, idx) => {
    dot.classList.toggle("filled", idx < enteredPin.length);
  });
}

function showLockScreen() {
  const savedPin = localStorage.getItem("polaris_pin");
  if (!savedPin) return;
  enteredPin = "";
  updatePinDots();
  const hasBio = Boolean(localStorage.getItem("polaris_bio_id"));
  $("lock-msg").textContent = hasBio ? "パスコード入力 または 🔐 で生体認証" : "パスコードを入力してください";
  $("bio-unlock-btn").style.visibility = hasBio ? "visible" : "hidden";
  $("lock-screen").classList.remove("hidden");
}

function unlockApp() {
  enteredPin = "";
  updatePinDots();
  $("lock-screen").classList.add("hidden");
}

document.querySelectorAll(".key-btn[data-key]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const key = btn.dataset.key;
    if (key === "del") {
      enteredPin = enteredPin.slice(0, -1);
      updatePinDots();
      return;
    }
    if (enteredPin.length >= 4) return;
    enteredPin += key;
    updatePinDots();
    if (enteredPin.length === 4) {
      if (enteredPin === localStorage.getItem("polaris_pin")) {
        unlockApp();
      } else {
        $("lock-msg").textContent = "パスコードが違います";
        enteredPin = "";
        setTimeout(updatePinDots, 250);
      }
    }
  });
});

function bufToBase64(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf)));
}
function base64ToBuf(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

$("enable-bio-btn").addEventListener("click", async () => {
  if (!localStorage.getItem("polaris_pin")) {
    alert("先に4桁のパスコードを設定してください。");
    return;
  }
  if (!window.PublicKeyCredential) {
    alert("このブラウザは生体認証に対応していません。");
    return;
  }
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    const userId = crypto.getRandomValues(new Uint8Array(16));
    const cred = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "ポラリス 共有日記", id: window.location.hostname },
        user: { id: userId, name: currentUser?.email || "polaris-user", displayName: userProfile.displayName },
        pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
        authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
        timeout: 60000
      }
    });
    localStorage.setItem("polaris_bio_id", bufToBase64(cred.rawId));
    alert("生体認証（Face ID / 指紋）を登録しました！");
  } catch (err) {
    alert("生体認証の登録に失敗しました: " + err.message);
  }
});

$("bio-unlock-btn").addEventListener("click", async () => {
  const bioId = localStorage.getItem("polaris_bio_id");
  if (!bioId || !window.PublicKeyCredential) return;
  try {
    const challenge = crypto.getRandomValues(new Uint8Array(32));
    await navigator.credentials.get({
      publicKey: {
        challenge,
        rpId: window.location.hostname,
        allowCredentials: [{ id: base64ToBuf(bioId), type: "public-key" }],
        userVerification: "required",
        timeout: 60000
      }
    });
    unlockApp();
  } catch {
    $("lock-msg").textContent = "生体認証に失敗しました。パスコードを入力してください";
  }
});

$("save-pin-btn").addEventListener("click", () => {
  const pin = $("set-pin-input").value.trim();
  if (!/^\d{4}$/.test(pin)) {
    alert("4桁の数字を入力してください。");
    return;
  }
  localStorage.setItem("polaris_pin", pin);
  $("set-pin-input").value = "";
  $("quick-lock-btn").classList.remove("hidden");
  alert("パスコードロックを設定しました！");
});

$("clear-pin-btn").addEventListener("click", () => {
  localStorage.removeItem("polaris_pin");
  localStorage.removeItem("polaris_bio_id");
  $("quick-lock-btn").classList.add("hidden");
  alert("ロックを解除（OFF）にしました。");
});

$("quick-lock-btn").addEventListener("click", showLockScreen);

if (localStorage.getItem("polaris_pin")) {
  $("quick-lock-btn").classList.remove("hidden");
  showLockScreen();
}

// ==========================================
// 2. 認証（Google & メール）
// ==========================================
$("google-login-btn").addEventListener("click", async () => {
  const provider = new GoogleAuthProvider();
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    if (err.code === "auth/popup-blocked" || err.code === "auth/cancelled-popup-request") {
      await signInWithRedirect(auth, provider);
    } else {
      alert("Googleログイン失敗: " + err.message);
    }
  }
});

$("email-login-btn").addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  const pass = $("auth-pass").value;
  if (!email || !pass) return alert("メールアドレスとパスワードを入力してください。");
  try {
    await signInWithEmailAndPassword(auth, email, pass);
  } catch (err) {
    alert("ログイン失敗: " + err.message);
  }
});

$("email-signup-btn").addEventListener("click", async () => {
  const email = $("auth-email").value.trim();
  const pass = $("auth-pass").value;
  if (!email || pass.length < 6) return alert("メールアドレスと6文字以上のパスワードを入力してください。");
  try {
    await createUserWithEmailAndPassword(auth, email, pass);
  } catch (err) {
    alert("新規登録失敗: " + err.message);
  }
});

$("logout-btn").addEventListener("click", async () => {
  if (!confirm("ログアウトしますか？")) return;
  closeAllModals();
  await signOut(auth);
});

onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    if (unsubGroups) unsubGroups();
    if (unsubDiaries) unsubDiaries();
    if (unsubEvents) unsubEvents();
    $("main-app").classList.add("hidden");
    $("auth-screen").classList.remove("hidden");
    return;
  }
  $("auth-screen").classList.add("hidden");
  $("main-app").classList.remove("hidden");
  await loadUserProfile();
  subscribeUserGroups();
});

async function loadUserProfile() {
  const ref = doc(db, "users", currentUser.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    userProfile = snap.data();
  } else {
    userProfile = {
      displayName: currentUser.displayName || (currentUser.email ? currentUser.email.split("@")[0] : "ユーザー"),
      color: "#818cf8"
    };
    await setDoc(ref, userProfile);
  }
  $("profile-name-input").value = userProfile.displayName || "";
  $("profile-color-input").value = userProfile.color || "#818cf8";
}

$("save-profile-btn").addEventListener("click", async () => {
  const name = $("profile-name-input").value.trim();
  const color = $("profile-color-input").value;
  if (!name) return alert("表示名を入力してください。");
  userProfile = { displayName: name, color };
  await setDoc(doc(db, "users", currentUser.uid), userProfile, { merge: true });
  alert("プロフィールを保存しました！");
});

// ==========================================
// 3. 共有グループ管理＆背景同期
// ==========================================
function subscribeUserGroups() {
  if (unsubGroups) unsubGroups();
  const q = query(collection(db, "groups"), where("memberIds", "array-contains", currentUser.uid));
  unsubGroups = onSnapshot(q, (snap) => {
    userGroups = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderGroupList();

    if (userGroups.length === 0) {
      currentGroupId = null;
      $("current-group-name").textContent = "グループ未所属";
      $("no-group-banner").classList.remove("hidden");
      applyBackground("preset", "polaris", false);
      monthDiaries = [];
      monthEvents = [];
      renderCalendar();
      renderDayDetail();
      return;
    }

    $("no-group-banner").classList.add("hidden");
    const exists = userGroups.find((g) => g.id === currentGroupId);
    const targetGroup = exists || userGroups[0];
    const groupChanged = targetGroup.id !== currentGroupId;
    currentGroupId = targetGroup.id;
    localStorage.setItem("polaris_last_group", currentGroupId);

    $("current-group-name").textContent = targetGroup.name;
    applyBackground(targetGroup.bgType || "preset", targetGroup.bgValue || "polaris", Boolean(targetGroup.isLight));
    renderBgPresets(targetGroup.bgType === "preset" ? targetGroup.bgValue : "");

    if (groupChanged || !unsubDiaries) {
      subscribeMonthData();
    }

    if (pendingShare) {
      openPostModal("diary");
      $("diary-music-input").value = pendingShare.url;
      $("diary-text-input").value = pendingShare.text;
      pendingShare = null;
    }
  });
}

function renderGroupList() {
  const el = $("group-list");
  if (userGroups.length === 0) {
    el.innerHTML = `<div style="font-size:13px; color:var(--text-sub); text-align:center; padding:8px;">まだグループがありません</div>`;
    return;
  }
  el.innerHTML = userGroups.map((g) => `
    <div class="card" style="margin-bottom:8px; display:flex; align-items:center; justify-content:space-between; gap:8px; border-color:${g.id === currentGroupId ? "#fde047" : "var(--border)"}">
      <div style="cursor:pointer; flex:1;" data-select-group="${g.id}">
        <div style="font-weight:700;">${g.id === currentGroupId ? "✦ " : ""}${escapeHtml(g.name)}</div>
        <div style="font-size:11px; color:var(--text-sub);">招待コード: <b>${escapeHtml(g.inviteCode)}</b> ・ ${g.memberIds.length}人</div>
      </div>
      <button class="btn btn-sub btn-sm" data-copy-code="${escapeHtml(g.inviteCode)}">コピー</button>
    </div>
  `).join("");

  el.querySelectorAll("[data-select-group]").forEach((node) => {
    node.addEventListener("click", () => {
      currentGroupId = node.dataset.selectGroup;
      localStorage.setItem("polaris_last_group", currentGroupId);
      const g = userGroups.find((item) => item.id === currentGroupId);
      if (g) {
        $("current-group-name").textContent = g.name;
        applyBackground(g.bgType || "preset", g.bgValue || "polaris", Boolean(g.isLight));
        renderBgPresets(g.bgType === "preset" ? g.bgValue : "");
      }
      renderGroupList();
      subscribeMonthData();
      closeAllModals();
    });
  });

  el.querySelectorAll("[data-copy-code]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(btn.dataset.copyCode);
        btn.textContent = "完了!";
        setTimeout(() => (btn.textContent = "コピー"), 1500);
      } catch {
        prompt("招待コードをコピーしてください", btn.dataset.copyCode);
      }
    });
  });
}

$("create-group-btn").addEventListener("click", async () => {
  const name = $("new-group-name").value.trim();
  if (!name) return alert("グループ名を入力してください。");
  const inviteCode = generateInviteCode();
  try {
    const gRef = await addDoc(collection(db, "groups"), {
      name,
      inviteCode,
      memberIds: [currentUser.uid],
      bgType: "preset",
      bgValue: "polaris",
      isLight: false,
      createdAt: Date.now(),
      createdBy: currentUser.uid
    });
    await setDoc(doc(db, "invites", inviteCode), { groupId: gRef.id, groupName: name });
    $("new-group-name").value = "";
    currentGroupId = gRef.id;
    localStorage.setItem("polaris_last_group", currentGroupId);
    alert(`グループ「${name}」を作成しました！\n招待コード: ${inviteCode}`);
    closeAllModals();
  } catch (err) {
    alert("グループ作成エラー: " + err.message);
  }
});

$("join-group-btn").addEventListener("click", async () => {
  const code = $("join-group-code").value.trim().toUpperCase();
  if (code.length < 4) return alert("招待コードを入力してください。");
  try {
    const invSnap = await getDoc(doc(db, "invites", code));
    if (!invSnap.exists()) return alert("招待コードが見つかりませんでした。");
    const { groupId, groupName } = invSnap.data();
    await updateDoc(doc(db, "groups", groupId), {
      memberIds: arrayUnion(currentUser.uid)
    });
    $("join-group-code").value = "";
    currentGroupId = groupId;
    localStorage.setItem("polaris_last_group", currentGroupId);
    alert(`グループ「${groupName}」に参加しました！`);
    closeAllModals();
  } catch (err) {
    alert("参加エラー: " + err.message);
  }
});

function applyBackground(type, value, isLight) {
  if (type === "custom" && value) {
    document.documentElement.style.setProperty("--bg-style", `url("${value}") center / cover no-repeat fixed`);
    document.body.classList.toggle("theme-light", false);
  } else {
    const preset = BG_PRESETS.find((p) => p.id === value) || BG_PRESETS[0];
    document.documentElement.style.setProperty("--bg-style", preset.css);
    document.body.classList.toggle("theme-light", Boolean(preset.light));
  }
}

function renderBgPresets(activeId) {
  const grid = $("bg-preset-grid");
  grid.innerHTML = BG_PRESETS.map((p) => `
    <div class="bg-swatch ${p.id === activeId ? "active" : ""}" data-bg-id="${p.id}" style="background:${p.css}">
      ${p.name}
    </div>
  `).join("");
  grid.querySelectorAll(".bg-swatch").forEach((el) => {
    el.addEventListener("click", async () => {
      if (!currentGroupId) return alert("先にグループを作成・選択してください。");
      const p = BG_PRESETS.find((item) => item.id === el.dataset.bgId);
      await updateDoc(doc(db, "groups", currentGroupId), {
        bgType: "preset",
        bgValue: p.id,
        isLight: p.light
      });
    });
  });
}
renderBgPresets("polaris");

$("custom-bg-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file || !currentGroupId) return;
  try {
    const dataUrl = await compressImage(file, 1080, 0.7);
    if (dataUrl.length > 750000) return alert("画像サイズが大きすぎます。別の画像をお試しください。");
    await updateDoc(doc(db, "groups", currentGroupId), {
      bgType: "custom",
      bgValue: dataUrl,
      isLight: false
    });
    alert("グループの共有背景を変更しました！");
  } catch (err) {
    alert("背景変更エラー: " + err.message);
  }
  e.target.value = "";
});

// ==========================================
// 4. カレンダー＆月間データリアルタイム同期
// ==========================================
function subscribeMonthData() {
  if (unsubDiaries) unsubDiaries();
  if (unsubEvents) unsubEvents();
  if (!currentGroupId) return;

  const ym = formatYearMonth(viewYear, viewMonth);

  const dq = query(collection(db, "groups", currentGroupId, "diaries"), where("yearMonth", "==", ym));
  unsubDiaries = onSnapshot(dq, (snap) => {
    monthDiaries = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderCalendar();
    renderDayDetail();
  });

  const eq = query(collection(db, "groups", currentGroupId, "events"), where("yearMonth", "==", ym));
  unsubEvents = onSnapshot(eq, (snap) => {
    monthEvents = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    renderCalendar();
    renderDayDetail();
  });
}

function renderCalendar() {
  $("cal-month-title").textContent = `${viewYear}年${viewMonth + 1}月`;
  const grid = $("cal-grid");
  grid.innerHTML = "";

  const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const todayStr = formatDate(new Date());

  const diaryDates = new Set(monthDiaries.map((d) => d.date));
  const eventDates = new Set(monthEvents.map((e) => e.date));

  for (let i = 0; i < firstDayOfWeek; i++) {
    grid.appendChild(document.createElement("div"));
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const dateStr = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const cell = document.createElement("div");
    cell.className = "cal-day";
    if (dateStr === todayStr) cell.classList.add("today");
    if (dateStr === selectedDateStr) cell.classList.add("selected");

    cell.innerHTML = `
      <span>${day}</span>
      <div class="cal-dots">
        ${diaryDates.has(dateStr) ? '<span class="dot-diary"></span>' : ""}
        ${eventDates.has(dateStr) ? '<span class="dot-event"></span>' : ""}
      </div>
    `;
    cell.addEventListener("click", () => {
      selectedDateStr = dateStr;
      renderCalendar();
      renderDayDetail();
    });
    grid.appendChild(cell);
  }
}

$("prev-month-btn").addEventListener("click", () => {
  viewMonth--;
  if (viewMonth < 0) { viewMonth = 11; viewYear--; }
  subscribeMonthData();
  renderCalendar();
});

$("next-month-btn").addEventListener("click", () => {
  viewMonth++;
  if (viewMonth > 11) { viewMonth = 0; viewYear++; }
  subscribeMonthData();
  renderCalendar();
});

// ==========================================
// 5. 日付詳細（予定＆日記タイムライン・音楽埋め込み）
// ==========================================
function renderMusicEmbed(rawUrl) {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return "";
  const safeUrl = escapeHtml(rawUrl);

  const yt = rawUrl.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
  if (yt) {
    return `
      <div class="music-box">
        <iframe height="200" src="https://www.youtube.com/embed/${yt[1]}" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen></iframe>
        <a class="music-link-card" href="${safeUrl}" target="_blank" rel="noopener noreferrer">
          <span style="font-size:12px;">🎵 YouTubeで開く</span><span>↗</span>
        </a>
      </div>`;
  }

  const nico = rawUrl.match(/(?:nicovideo\.jp\/watch\/|nico\.ms\/)([a-z]{2}\d+)/i);
  if (nico) {
    return `
      <div class="music-box">
        <iframe height="200" src="https://embed.nicovideo.jp/watch/${nico[1]}" allowfullscreen></iframe>
        <a class="music-link-card" href="${safeUrl}" target="_blank" rel="noopener noreferrer">
          <span style="font-size:12px;">🎵 ニコニコ動画で開く</span><span>↗</span>
        </a>
      </div>`;
  }

  const sp = rawUrl.match(/open\.spotify\.com\/(?:intl-[a-z]+\/)?(track|album|playlist)\/([A-Za-z0-9]+)/);
  if (sp) {
    return `
      <div class="music-box">
        <iframe height="152" src="https://open.spotify.com/embed/${sp[1]}/${sp[2]}?utm_source=generator" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"></iframe>
        <a class="music-link-card" href="${safeUrl}" target="_blank" rel="noopener noreferrer">
          <span style="font-size:12px;">🎵 Spotifyアプリで開く</span><span>↗</span>
        </a>
      </div>`;
  }

  if (rawUrl.includes("music.apple.com/")) {
    const embedUrl = escapeHtml(rawUrl.replace("music.apple.com/", "embed.music.apple.com/"));
    return `
      <div class="music-box">
        <iframe height="175" src="${embedUrl}" allow="autoplay *; encrypted-media *; fullscreen *"></iframe>
        <a class="music-link-card" href="${safeUrl}" target="_blank" rel="noopener noreferrer">
          <span style="font-size:12px;">🎵 Apple Musicで開く</span><span>↗</span>
        </a>
      </div>`;
  }

  let label = "音楽リンクを開く";
  if (rawUrl.includes("music.line.me")) label = "LINE MUSICで聴く";
  else if (rawUrl.includes("music.amazon")) label = "Amazon Musicで聴く";
  else if (rawUrl.includes("soundcloud.com")) label = "SoundCloudで聴く";

  return `
    <div class="music-box">
      <a class="music-link-card" href="${safeUrl}" target="_blank" rel="noopener noreferrer">
        <div style="overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
          <div style="font-weight:700; font-size:14px;">🎧 ${label}</div>
          <div style="font-size:11px; color:var(--text-sub); overflow:hidden; text-overflow:ellipsis;">${safeUrl}</div>
        </div>
        <span style="font-size:18px;">↗</span>
      </a>
    </div>`;
}

function renderDayDetail() {
  const [y, m, d] = selectedDateStr.split("-");
  $("selected-date-label").textContent = `${y}年${Number(m)}月${Number(d)}日`;

  const dayEvents = monthEvents
    .filter((e) => e.date === selectedDateStr)
    .sort((a, b) => (a.startTime || "").localeCompare(b.startTime || ""));

  $("events-list").innerHTML = dayEvents.map((ev) => `
    <div class="event-item">
      <div class="event-time">${escapeHtml(ev.startTime || "--:--")}〜${escapeHtml(ev.endTime || "")}</div>
      <div class="event-body">
        <div class="event-title">${escapeHtml(ev.title)}</div>
        ${ev.memo ? `<div class="event-meta">${escapeHtml(ev.memo)}</div>` : ""}
        <div class="event-meta">登録: ${escapeHtml(ev.authorName)}</div>
      </div>
      ${ev.authorId === currentUser?.uid ? `<button class="icon-btn" style="width:30px;height:30px;font-size:13px;" data-del-event="${ev.id}">🗑️</button>` : ""}
    </div>
  `).join("");

  $("events-list").querySelectorAll("[data-del-event]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (confirm("この予定を削除しますか？")) {
        await deleteDoc(doc(db, "groups", currentGroupId, "events", btn.dataset.delEvent));
      }
    });
  });

  const dayDiaries = monthDiaries
    .filter((item) => item.date === selectedDateStr)
    .sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));

  if (dayDiaries.length === 0 && dayEvents.length === 0) {
    $("diaries-list").innerHTML = `<div class="card" style="text-align:center; font-size:13px; color:var(--text-sub);">この日の記録はまだありません。右下の「＋」から書いてみよう！</div>`;
    return;
  }

  $("diaries-list").innerHTML = dayDiaries.map((item) => {
    const initial = (item.authorName || "?").slice(0, 1);
    const timeStr = item.createdAt ? new Date(item.createdAt).toLocaleTimeString("ja-JP", { hour: "2-digit", minute: "2-digit" }) : "";
    return `
      <article class="diary-card">
        <div class="diary-header">
          <div class="author-info">
            <div class="avatar" style="background:${escapeHtml(item.authorColor || "#818cf8")}">${escapeHtml(initial)}</div>
            <div>
              <div class="author-name">${escapeHtml(item.authorName || "ユーザー")}</div>
              <div class="post-time">${timeStr}</div>
            </div>
          </div>
          ${item.authorId === currentUser?.uid ? `<button class="icon-btn" style="width:30px;height:30px;font-size:13px;" data-del-diary="${item.id}">🗑️</button>` : ""}
        </div>
        ${item.text ? `<div class="diary-text">${escapeHtml(item.text)}</div>` : ""}
        ${item.imageData ? `<img class="diary-img" src="${item.imageData}" alt="添付画像">` : ""}
        ${renderMusicEmbed(item.musicUrl)}
      </article>
    `;
  }).join("");

  $("diaries-list").querySelectorAll("[data-del-diary]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (confirm("この日記を削除しますか？")) {
        await deleteDoc(doc(db, "groups", currentGroupId, "diaries", btn.dataset.delDiary));
      }
    });
  });
}

// ==========================================
// 6. 投稿モーダル（画像圧縮・日記・予定）
// ==========================================
function compressImage(file, maxSize = 900, quality = 0.72) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxSize || height > maxSize) {
          if (width > height) { height = Math.round((height * maxSize) / width); width = maxSize; }
          else { width = Math.round((width * maxSize) / height); height = maxSize; }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = ev.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

$("diary-image-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  $("image-status").textContent = "圧縮中...";
  try {
    pendingImageDataUrl = await compressImage(file, 900, 0.72);
    $("diary-image-preview").src = pendingImageDataUrl;
    $("diary-image-preview").classList.remove("hidden");
    $("image-status").textContent = "添付OK";
  } catch {
    $("image-status").textContent = "読み込み失敗";
    pendingImageDataUrl = "";
  }
});

$("paste-music-btn").addEventListener("click", async () => {
  try {
    const txt = await navigator.clipboard.readText();
    if (txt) $("diary-music-input").value = txt.trim();
  } catch {
    alert("クリップボードを読み取れませんでした。入力欄を長押しして貼り付けてください。");
  }
});

$("submit-diary-btn").addEventListener("click", async () => {
  if (!currentGroupId) return alert("先にグループを作成または参加してください。");
  const text = $("diary-text-input").value.trim();
  const musicUrl = $("diary-music-input").value.trim();
  if (!text && !pendingImageDataUrl && !musicUrl) return alert("本文・画像・曲リンクのいずれかを入力してください。");

  $("submit-diary-btn").disabled = true;
  try {
    await addDoc(collection(db, "groups", currentGroupId, "diaries"), {
      date: selectedDateStr,
      yearMonth: selectedDateStr.slice(0, 7),
      text,
      musicUrl,
      imageData: pendingImageDataUrl,
      authorId: currentUser.uid,
      authorName: userProfile.displayName,
      authorColor: userProfile.color,
      createdAt: Date.now()
    });
    $("diary-text-input").value = "";
    $("diary-music-input").value = "";
    $("diary-image-input").value = "";
    $("diary-image-preview").classList.add("hidden");
    $("image-status").textContent = "";
    pendingImageDataUrl = "";
    closeAllModals();
  } catch (err) {
    alert("投稿エラー: " + err.message);
  } finally {
    $("submit-diary-btn").disabled = false;
  }
});

$("submit-event-btn").addEventListener("click", async () => {
  if (!currentGroupId) return alert("先にグループを作成または参加してください。");
  const title = $("event-title-input").value.trim();
  if (!title) return alert("予定のタイトルを入力してください。");

  $("submit-event-btn").disabled = true;
  try {
    await addDoc(collection(db, "groups", currentGroupId, "events"), {
      date: selectedDateStr,
      yearMonth: selectedDateStr.slice(0, 7),
      title,
      startTime: $("event-start-input").value,
      endTime: $("event-end-input").value,
      memo: $("event-memo-input").value.trim(),
      authorId: currentUser.uid,
      authorName: userProfile.displayName,
      createdAt: Date.now()
    });
    $("event-title-input").value = "";
    $("event-memo-input").value = "";
    closeAllModals();
  } catch (err) {
    alert("予定追加エラー: " + err.message);
  } finally {
    $("submit-event-btn").disabled = false;
  }
});

// ==========================================
// 7. モーダル＆タブ制御
// ==========================================
function closeAllModals() {
  document.querySelectorAll(".modal").forEach((m) => m.classList.add("hidden"));
}

function openPostModal(tab = "diary") {
  if (!currentGroupId) {
    $("group-modal").classList.remove("hidden");
    return;
  }
  const [y, m, d] = selectedDateStr.split("-");
  $("post-modal-date").textContent = `${y}/${Number(m)}/${Number(d)} に追加`;
  switchPostTab(tab);
  $("post-modal").classList.remove("hidden");
}

function switchPostTab(tab) {
  document.querySelectorAll("[data-post-tab]").forEach((b) => b.classList.toggle("active", b.dataset.postTab === tab));
  $("form-diary").classList.toggle("hidden", tab !== "diary");
  $("form-event").classList.toggle("hidden", tab !== "event");
}

document.querySelectorAll("[data-post-tab]").forEach((btn) => {
  btn.addEventListener("click", () => switchPostTab(btn.dataset.postTab));
});
document.querySelectorAll(".close-modal-btn").forEach((btn) => btn.addEventListener("click", closeAllModals));
$("open-post-btn").addEventListener("click", () => openPostModal("diary"));
$("open-group-btn").addEventListener("click", () => $("group-modal").classList.remove("hidden"));
$("banner-open-group-btn").addEventListener("click", () => $("group-modal").classList.remove("hidden"));
$("open-settings-btn").addEventListener("click", () => $("settings-modal").classList.remove("hidden"));

renderCalendar();
