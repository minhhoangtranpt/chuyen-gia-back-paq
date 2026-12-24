import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  initializeFirestore,
  getFirestore,
  doc,
  getDoc,
  getDocs,
  setDoc,
  collection,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

window.__COORD_BOOTED__ = true;

// Cấu hình Firebase dự án danh-gia-chuyen-gia
const firebaseConfig = {
  apiKey: "AIzaSyDhlUU3XIV2I2diaaQQ4NQ4MihOAv_Dzek",
  authDomain: "danh-gia-chuyen-gia.firebaseapp.com",
  projectId: "danh-gia-chuyen-gia",
  storageBucket: "danh-gia-chuyen-gia.firebasestorage.app",
  messagingSenderId: "194198943170",
  appId: "1:194198943170:web:200d76936ccc407338125b",
  measurementId: "G-BB8PF7V7RF"
};

const COORDINATOR_EMAILS = [
  "hoangtran1483@gmail.com",
  "nghiencuukhoahoc.ltv@gmail.com"
];

const DEFAULT_TOOL_NAME = "Chuyển ngữ - Back Pain Attitudes Questionnaire";

const DEGREE_OPTIONS = [
  "",
  "Cử nhân (CN)",
  "Thạc sĩ (ThS)",
  "Tiến sĩ (TS)",
  "Phó Giáo sư (PGS.TS)",
  "Giáo sư (GS.TS)"
];

const SCORE_LEVELS = {
  1: "Không phù hợp",
  2: "Ít phù hợp",
  3: "Phù hợp",
  4: "Rất phù hợp"
};

function isCoordinatorEmail(email) {
  return Boolean(email && COORDINATOR_EMAILS.includes(String(email).trim().toLowerCase()));
}

function normalizeDegreeOption(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (DEGREE_OPTIONS.includes(val)) return val;
  return DEGREE_OPTIONS.find(opt => opt && opt.includes(`(${val})`)) || "";
}

function extractDegreeShort(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  const match = val.match(/\(([^)]+)\)/);
  return match ? match[1].trim() : val;
}

function formatDisplayName(profile) {
  if (!profile) return "";
  const full = String(profile.fullName || profile.name || "").trim();
  const shortDeg = extractDegreeShort(profile.degree || profile.title || "");
  if (!full) return shortDeg;
  return shortDeg ? `${shortDeg}. ${full}` : full;
}

function getProfileSpecialty(p) { return String(p?.specialty || "").trim(); }
function getProfileOrg(p) { return String(p?.org || p?.workplace || "").trim(); }

function getScoreValue(ratingsObj, itemId) {
  const n = Number(ratingsObj?.[itemId]);
  return [1, 2, 3, 4].includes(n) ? n : 0;
}

function getLevelLabel(val) {
  return SCORE_LEVELS[Number(val)] || "";
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDateTimeVN(dateObj) {
  if (!dateObj) return "";
  const d = dateObj instanceof Date ? dateObj : (dateObj.toDate ? dateObj.toDate() : new Date(dateObj));
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("vi-VN", { hour12: false });
}

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function withTimeout(promise, ms = 8000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("TIMEOUT")), ms))
  ]);
}

if (!firebaseConfig?.apiKey || !firebaseConfig?.projectId) {
  document.getElementById("firebase-config-notice")?.classList.remove("hidden");
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
let db;
try {
  db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });
} catch {
  db = getFirestore(app);
}
const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: "select_account" });

// State
let currentUser = null;
let userProfile = null;
let configData = {
  title: DEFAULT_TOOL_NAME,
  version: "T-12",
  configVersion: 1,
  isOpen: true,
  items: []
};
let editableItems = [];
let usersMap = new Map();
let draftsList = [];
let historyList = [];

function showScreen(id) {
  ["loading-screen", "login-screen", "denied-screen", "profile-setup-screen", "workspace-wrapper"].forEach(s => {
    document.getElementById(s)?.classList.toggle("hidden", s !== id);
  });
}

function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove("hidden");
  el.classList.add("flex");
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add("hidden");
  el.classList.remove("flex");
}
window.closeModal = closeModal;

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const tone = type === "success"
    ? "bg-emerald-600 text-white border-emerald-700"
    : type === "error"
      ? "bg-rose-600 text-white border-rose-700"
      : "bg-sky-950 text-white border-sky-900";
  const toast = document.createElement("div");
  toast.className = `pointer-events-auto max-w-sm px-4 py-2.5 rounded-xl border shadow-lg text-sm font-medium transition-opacity duration-200 ${tone}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = "0";
    setTimeout(() => toast.remove(), 220);
  }, 3300);
}

function applyToolNameToUI(title) {
  const clean = String(title || "").trim() || DEFAULT_TOOL_NAME;
  document.title = `Điều phối hội đồng | ${clean}`;
  document.getElementById("header-tool-name").textContent = clean;
  document.getElementById("login-tool-name").textContent = clean;
}

function genId() {
  return "it_" + Date.now().toString(36) + "_" + Math.random().toString(36).slice(2, 7);
}

function tsToMs(val) {
  if (!val) return 0;
  if (typeof val.toMillis === "function") return val.toMillis();
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

function getLatestSubmissionsByExpert() {
  const byUid = new Map();
  for (const rec of historyList) {
    const key = rec.uid || rec.email;
    const prev = byUid.get(key);
    if (!prev || tsToMs(rec.submittedAt) >= tsToMs(prev.submittedAt)) {
      byUid.set(key, rec);
    }
  }
  return Array.from(byUid.values()).sort((a, b) => tsToMs(b.submittedAt) - tsToMs(a.submittedAt));
}

function computeStatsForItems(items, submissions) {
  const threshold = Number(document.getElementById("cvi-threshold-select").value || 0.78);
  return items.map((it, idx) => {
    const scores = [];
    for (const sub of submissions) {
      const val = getScoreValue(sub.ratings, it.id);
      if (val >= 1 && val <= 4) scores.push(val);
    }
    const n = scores.length;
    const agree = scores.filter(v => v >= 3).length;
    const mean = n > 0 ? scores.reduce((a, b) => a + b, 0) / n : null;
    let sd = null;
    if (n > 1 && mean !== null) {
      const variance = scores.reduce((acc, v) => acc + Math.pow(v - mean, 2), 0) / (n - 1);
      sd = Math.sqrt(variance);
    } else if (n === 1) {
      sd = 0;
    }
    const icvi = n > 0 ? agree / n : null;
    const pass = icvi !== null && icvi >= threshold;
    const ua = n > 0 && agree === n;
    return { item: it, stt: idx + 1, n, agree, mean, sd, icvi, pass, ua };
  });
}

function renderOverview() {
  const items = configData.items || [];
  const latestSubs = getLatestSubmissionsByExpert();
  const draftOnlyCount = draftsList.filter(d => d.status !== "submitted" && !latestSubs.some(s => s.uid === d.uid)).length;
  const threshold = Number(document.getElementById("cvi-threshold-select").value || 0.78);

  document.getElementById("kpi-experts").textContent = `${latestSubs.length} / ${draftOnlyCount}`;

  const rows = computeStatsForItems(items, latestSubs);
  const validMeans = rows.map(r => r.mean).filter(v => v !== null);
  const validICVI = rows.map(r => r.icvi).filter(v => v !== null);
  const overallMean = validMeans.length ? (validMeans.reduce((a, b) => a + b, 0) / validMeans.length) : null;
  const scviAve = validICVI.length ? (validICVI.reduce((a, b) => a + b, 0) / validICVI.length) : null;
  const scviUA = items.length && validICVI.length ? (rows.filter(r => r.ua).length / items.length) : null;
  const passCount = rows.filter(r => r.pass).length;

  document.getElementById("kpi-mean").textContent = overallMean !== null ? overallMean.toFixed(2) : "—";
  document.getElementById("kpi-scvi").textContent = scviAve !== null
    ? `${scviAve.toFixed(2)} / ${scviUA.toFixed(2)}`
    : "—";
  document.getElementById("kpi-pass-count").textContent = validICVI.length && items.length
    ? `${passCount}/${items.length}`
    : "—";

  document.getElementById("scvi-breakdown").innerHTML = `
    <span><strong class="text-sky-800">Số mục:</strong> ${items.length}</span>
    <span><strong class="text-sky-800">Điểm TB chung:</strong> ${overallMean !== null ? overallMean.toFixed(2) : "—"}</span>
    <span><strong class="text-sky-800">S-CVI/Ave:</strong> ${scviAve !== null ? scviAve.toFixed(2) : "—"}</span>
    <span><strong class="text-sky-800">S-CVI/UA:</strong> ${scviUA !== null ? scviUA.toFixed(2) : "—"}</span>
  `;

  const tbody = document.getElementById("cvi-tbody");
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="9" class="text-center py-8 text-sm text-slate-500">Chưa có bộ mục. Chuyển sang tab "Chỉnh sửa bộ công cụ &amp; mục" để thêm hoặc nhập Excel.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => {
    const icviCls = r.icvi === null ? "text-slate-400" : (r.icvi >= threshold ? "text-emerald-700" : "text-rose-600");
    const verdict = r.icvi === null
      ? `<span class="text-slate-400 text-sm">—</span>`
      : r.pass
        ? `<span class="px-2 py-0.5 text-xs font-bold rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200">Đạt</span>`
        : `<span class="px-2 py-0.5 text-xs font-bold rounded-lg bg-rose-100 text-rose-700 border border-rose-200">Cần rà soát</span>`;

    return `
      <tr class="hover:bg-sky-50/40 transition-colors">
        <td class="text-center text-sm font-bold text-sky-950">${r.stt}</td>
        <td class="text-sm text-slate-700 whitespace-pre-wrap">${escapeHtml(r.item.en)}</td>
        <td class="text-sm font-medium text-sky-950 whitespace-pre-wrap">${escapeHtml(r.item.vi)}</td>
        <td class="text-center text-sm font-medium text-slate-700">${r.n}</td>
        <td class="text-center">
          <div class="text-sm font-bold text-sky-950">${r.mean !== null ? r.mean.toFixed(2) : "—"}</div>
          ${r.sd !== null ? `<div class="text-[11px] text-slate-500">± ${r.sd.toFixed(2)}</div>` : ""}
        </td>
        <td class="text-center text-sm font-medium text-slate-700">${r.n > 0 ? `${r.agree}/${r.n}` : "—"}</td>
        <td class="text-center text-sm font-bold ${icviCls}">${r.icvi !== null ? r.icvi.toFixed(2) : "—"}</td>
        <td class="text-center">${verdict}</td>
        <td class="text-center">
          <button type="button" class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 btn-item-detail" data-item-id="${escapeHtml(r.item.id)}">Xem</button>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll(".btn-item-detail").forEach(btn => {
    btn.addEventListener("click", () => openItemDetailModal(btn.dataset.itemId));
  });
}

function openItemDetailModal(itemId) {
  const idx = (configData.items || []).findIndex(it => it.id === itemId);
  if (idx === -1) return;
  const item = configData.items[idx];
  const latestSubs = getLatestSubmissionsByExpert();

  document.getElementById("item-detail-title").textContent = `Chi tiết đánh giá — Mục ${idx + 1}`;
  const rowsHtml = latestSubs.map(sub => {
    const val = getScoreValue(sub.ratings, itemId);
    const note = val <= 3 ? (sub.notes?.[itemId] || "") : "";
    const name = sub.profile?.displayName || formatDisplayName(sub.profile) || sub.email;
    const spec = getProfileSpecialty(sub.profile);
    const org = getProfileOrg(sub.profile);
    const color = val === 1 ? "text-rose-600" : val === 2 ? "text-amber-600" : val === 3 ? "text-sky-600" : val === 4 ? "text-emerald-600" : "text-slate-400";
    return `
      <tr>
        <td>
          <div class="text-sm font-bold text-sky-950">${escapeHtml(name)}</div>
          <div class="text-xs text-slate-500">${escapeHtml([spec, org].filter(Boolean).join(" — "))}</div>
        </td>
        <td class="text-center text-sm font-bold ${color}">${val ? `${val} - ${getLevelLabel(val)}` : "—"}</td>
        <td class="text-sm text-slate-700 whitespace-pre-wrap">${escapeHtml(note)}</td>
      </tr>
    `;
  }).join("");

  document.getElementById("item-detail-body").innerHTML = `
    <div class="bg-white rounded-2xl border border-sky-200 p-4 mb-4 space-y-1.5 text-sm shadow-sm">
      <div><span class="font-bold text-sky-800">TIẾNG ANH:</span> <span class="text-slate-700">${escapeHtml(item.en)}</span></div>
      <div><span class="font-bold text-sky-800">TIẾNG VIỆT:</span> <span class="font-medium text-sky-950">${escapeHtml(item.vi)}</span></div>
    </div>
    <div class="bg-white rounded-2xl border border-sky-200 overflow-hidden shadow-sm">
      <div class="overflow-x-auto">
        <table class="beaton-table" style="min-width: 680px;">
          <thead>
            <tr>
              <th style="width: 30%;">Chuyên gia</th>
              <th style="width: 180px;">Mức độ phù hợp</th>
              <th>Góp ý chỉnh sửa</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml || `<tr><td colspan="3" class="text-center py-6 text-sm text-slate-500">Chưa có chuyên gia nào gửi đánh giá.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
  openModal("item-detail-modal");
}

function renderExpertsAndHistory() {
  const items = configData.items || [];
  const itemsCount = items.length;
  const latestSubs = getLatestSubmissionsByExpert();

  const rosterMap = new Map();
  usersMap.forEach((u, uid) => {
    rosterMap.set(uid, { uid, profile: u, email: u.email, draft: null, latestSub: null });
  });
  draftsList.forEach(d => {
    if (!rosterMap.has(d.uid)) rosterMap.set(d.uid, { uid: d.uid, profile: d.profile || {}, email: d.email, draft: d, latestSub: null });
    else rosterMap.get(d.uid).draft = d;
  });
  latestSubs.forEach(s => {
    if (!rosterMap.has(s.uid)) rosterMap.set(s.uid, { uid: s.uid, profile: s.profile || {}, email: s.email, draft: null, latestSub: s });
    else rosterMap.get(s.uid).latestSub = s;
  });

  const roster = Array.from(rosterMap.values());
  document.getElementById("expert-stats-line").textContent =
    `Tổng tài khoản: ${roster.length} • Đã nộp: ${latestSubs.length} • Tổng bản lịch sử: ${historyList.length}`;

  document.getElementById("roster-tbody").innerHTML = roster.map((entry, i) => {
    const name = entry.profile?.displayName || formatDisplayName(entry.profile) || "—";
    const email = entry.email || entry.profile?.email || "";
    const spec = getProfileSpecialty(entry.profile) || "—";
    const org = getProfileOrg(entry.profile) || "—";
    let status = `<span class="text-xs font-medium text-slate-500">Chưa bắt đầu</span>`;
    if (entry.latestSub && entry.draft?.status === "draft") {
      status = `<span class="px-2 py-0.5 text-xs font-semibold rounded-lg bg-sky-100 text-sky-800 border border-sky-200">Đang sửa bản mới</span>`;
    } else if (entry.latestSub) {
      status = `<span class="px-2 py-0.5 text-xs font-bold rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200">Đã nộp</span>`;
    } else if (entry.draft) {
      status = `<span class="px-2 py-0.5 text-xs font-semibold rounded-lg bg-amber-100 text-amber-800 border border-amber-200">Đang chấm (nháp)</span>`;
    }

    const rSrc = entry.draft?.ratings || entry.latestSub?.ratings || {};
    const nSrc = entry.draft?.notes || entry.latestSub?.notes || {};
    const doneItems = items.filter(it => {
      const val = getScoreValue(rSrc, it.id);
      if (val === 4) return true;
      if (val >= 1 && val <= 3) return String(nSrc[it.id] || "").trim().length > 0;
      return false;
    }).length;
    const lastTime = entry.draft?.updatedAt || entry.latestSub?.submittedAt || entry.profile?.updatedAt;

    return `
      <tr class="hover:bg-sky-50/40 transition-colors">
        <td class="text-center text-sm font-bold text-sky-950">${i + 1}</td>
        <td class="text-sm font-semibold text-sky-950">${escapeHtml(name)}</td>
        <td class="text-xs font-mono text-slate-600">${escapeHtml(email)}</td>
        <td class="text-sm text-slate-700">${escapeHtml(spec)}</td>
        <td class="text-sm text-slate-700">${escapeHtml(org)}</td>
        <td class="text-center">${status}</td>
        <td class="text-center text-sm font-semibold text-sky-950">${doneItems}/${itemsCount}</td>
        <td class="text-center text-xs font-mono text-slate-600">${escapeHtml(formatDateTimeVN(lastTime))}</td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="8" class="text-center py-6 text-sm text-slate-500">Chưa có chuyên gia nào đăng nhập.</td></tr>`;

  const listToShow = document.getElementById("chk-latest-only").checked ? latestSubs : historyList;
  document.getElementById("history-tbody").innerHTML = listToShow.map((sub, i) => {
    const name = sub.profile?.displayName || formatDisplayName(sub.profile) || sub.email;
    const snapItems = sub.itemsSnapshot || items;
    const scores = snapItems.map(it => getScoreValue(sub.ratings, it.id)).filter(v => v >= 1 && v <= 4);
    const meanTxt = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : "—";
    return `
      <tr class="hover:bg-sky-50/40 transition-colors">
        <td class="text-center text-sm font-bold text-sky-950">${i + 1}</td>
        <td class="text-sm font-semibold text-sky-950">${escapeHtml(name)}</td>
        <td class="text-xs font-mono text-slate-600">${escapeHtml(sub.email || "")}</td>
        <td class="text-center text-sm text-slate-700">${escapeHtml(sub.version || "")}</td>
        <td class="text-center text-sm font-medium text-sky-950">${sub.itemCount ?? snapItems.length}</td>
        <td class="text-center text-sm font-bold text-sky-950">${meanTxt}</td>
        <td class="text-center text-xs font-mono text-slate-600">${escapeHtml(formatDateTimeVN(sub.submittedAt))}</td>
        <td class="text-center">
          <button type="button" class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 btn-view-sub" data-sub-id="${escapeHtml(sub.id)}">Xem</button>
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="8" class="text-center py-6 text-sm text-slate-500">Chưa có bài nộp nào.</td></tr>`;

  document.querySelectorAll(".btn-view-sub").forEach(btn => {
    btn.addEventListener("click", () => openSubDetailModal(btn.dataset.subId));
  });
}

function openSubDetailModal(subId) {
  const sub = historyList.find(s => s.id === subId);
  if (!sub) return;
  const name = sub.profile?.displayName || formatDisplayName(sub.profile) || sub.email;
  const spec = getProfileSpecialty(sub.profile);
  const org = getProfileOrg(sub.profile);
  document.getElementById("submitted-preview-modal-title").textContent = `Bài nộp: ${name}`;
  const items = sub.itemsSnapshot || configData.items || [];

  document.getElementById("submitted-preview-modal-body").innerHTML = `
    <div class="bg-white rounded-2xl border border-sky-200 p-4 mb-4 text-sm space-y-1 shadow-sm">
      <div><strong class="text-sky-800">Email:</strong> <span class="font-mono text-xs">${escapeHtml(sub.email || "")}</span>${spec ? ` • <strong class="text-sky-800">Chuyên ngành:</strong> ${escapeHtml(spec)}` : ""}${org ? ` • <strong class="text-sky-800">Đơn vị:</strong> ${escapeHtml(org)}` : ""}</div>
      <div><strong class="text-sky-800">Thời gian nộp:</strong> ${escapeHtml(formatDateTimeVN(sub.submittedAt))} • <strong class="text-sky-800">Phiên bản:</strong> ${escapeHtml(sub.version || "")}</div>
    </div>
    <div class="bg-white rounded-2xl border border-sky-200 overflow-hidden shadow-sm">
      <div class="overflow-x-auto">
        <table class="beaton-table" style="min-width: 780px;">
          <thead>
            <tr>
              <th style="width: 56px;">STT</th>
              <th>TIẾNG ANH</th>
              <th>TIẾNG VIỆT</th>
              <th style="width: 165px;">MỨC ĐỘ PHÙ HỢP</th>
              <th>GÓP Ý CHỈNH SỬA</th>
            </tr>
          </thead>
          <tbody>
            ${items.map((it, idx) => {
              const val = getScoreValue(sub.ratings, it.id);
              const note = val <= 3 ? (sub.notes?.[it.id] || "") : "";
              return `
                <tr>
                  <td class="text-center text-sm font-bold text-sky-950">${it.stt || idx + 1}</td>
                  <td class="text-sm text-slate-700 whitespace-pre-wrap">${escapeHtml(it.en)}</td>
                  <td class="text-sm font-medium text-sky-950 whitespace-pre-wrap">${escapeHtml(it.vi)}</td>
                  <td class="text-center text-sm font-bold text-sky-950">${val ? `${val} - ${getLevelLabel(val)}` : "—"}</td>
                  <td class="text-sm text-slate-700 whitespace-pre-wrap">${escapeHtml(note)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
  openModal("submitted-preview-modal");
}

function renderConfigEditor() {
  document.getElementById("cfg-title").value = configData.title || "";
  document.getElementById("cfg-version").value = configData.version || "";
  document.getElementById("cfg-is-open").checked = configData.isOpen !== false;

  const tbody = document.getElementById("config-items-tbody");
  if (!editableItems.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center py-8 text-sm text-slate-500">Chưa có mục nào. Dùng "+ Thêm mục", "Tạo nhanh 24 mục trống", "Dán từ Excel" hoặc "Nhập Excel".</td></tr>`;
    return;
  }

  tbody.innerHTML = editableItems.map((it, idx) => `
    <tr class="hover:bg-sky-50/40 transition-colors">
      <td class="text-center text-sm font-bold text-sky-950">${idx + 1}</td>
      <td>
        <textarea class="auto-textarea edit-en w-full px-3 py-2 text-sm rounded-xl border border-sky-200 focus:ring-2 focus:ring-sky-400 focus:border-sky-400 outline-none bg-white text-sky-950" data-idx="${idx}">${escapeHtml(it.en)}</textarea>
      </td>
      <td>
        <textarea class="auto-textarea edit-vi w-full px-3 py-2 text-sm rounded-xl border border-sky-200 focus:ring-2 focus:ring-sky-400 focus:border-sky-400 outline-none bg-white text-sky-950" data-idx="${idx}">${escapeHtml(it.vi)}</textarea>
      </td>
      <td class="text-center">
        <div class="flex flex-col items-center gap-1.5">
          <div class="flex gap-1">
            <button type="button" class="px-2 py-1 text-xs font-bold rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 disabled:opacity-40 btn-move-up" data-idx="${idx}" ${idx === 0 ? "disabled" : ""}>▲</button>
            <button type="button" class="px-2 py-1 text-xs font-bold rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 disabled:opacity-40 btn-move-down" data-idx="${idx}" ${idx === editableItems.length - 1 ? "disabled" : ""}>▼</button>
          </div>
          <button type="button" class="px-3 py-1 text-xs font-semibold rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 btn-del-item" data-idx="${idx}">Xóa</button>
        </div>
      </td>
    </tr>
  `).join("");

  const resize = el => {
    el.style.height = "auto";
    el.style.height = Math.max(68, el.scrollHeight) + "px";
  };
  tbody.querySelectorAll(".edit-en").forEach(ta => {
    resize(ta);
    ta.addEventListener("input", () => {
      resize(ta);
      editableItems[Number(ta.dataset.idx)].en = ta.value;
    });
  });
  tbody.querySelectorAll(".edit-vi").forEach(ta => {
    resize(ta);
    ta.addEventListener("input", () => {
      resize(ta);
      editableItems[Number(ta.dataset.idx)].vi = ta.value;
    });
  });
  tbody.querySelectorAll(".btn-move-up").forEach(btn => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.idx);
      if (i > 0) {
        [editableItems[i - 1], editableItems[i]] = [editableItems[i], editableItems[i - 1]];
        renderConfigEditor();
      }
    });
  });
  tbody.querySelectorAll(".btn-move-down").forEach(btn => {
    btn.addEventListener("click", () => {
      const i = Number(btn.dataset.idx);
      if (i < editableItems.length - 1) {
        [editableItems[i + 1], editableItems[i]] = [editableItems[i], editableItems[i + 1]];
        renderConfigEditor();
      }
    });
  });
  tbody.querySelectorAll(".btn-del-item").forEach(btn => {
    btn.addEventListener("click", () => {
      editableItems.splice(Number(btn.dataset.idx), 1);
      renderConfigEditor();
    });
  });
}

function normalizeHeader(h) {
  return String(h || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

function buildCVISheetRows(items, latestSubs, threshold) {
  const stats = computeStatsForItems(items, latestSubs);
  const rows = stats.map(r => {
    const notesMerged = latestSubs
      .map(sub => {
        const s = getScoreValue(sub.ratings, r.item.id);
        if (s > 3) return "";
        const note = String(sub.notes?.[r.item.id] || "").trim();
        if (!note) return "";
        const name = sub.profile?.displayName || formatDisplayName(sub.profile) || sub.email;
        return `[${name} - ${s}đ]: ${note}`;
      })
      .filter(Boolean)
      .join("\n");

    return {
      "STT": r.stt,
      "TIẾNG ANH": r.item.en,
      "TIẾNG VIỆT": r.item.vi,
      "SỐ CHUYÊN GIA": r.n,
      "ĐIỂM TB": r.mean !== null ? Number(r.mean.toFixed(2)) : "",
      "ĐỘ LỆCH CHUẨN (SD)": r.sd !== null ? Number(r.sd.toFixed(2)) : "",
      "SỐ CHỌN 3-4": r.n > 0 ? r.agree : "",
      "I-CVI": r.icvi !== null ? Number(r.icvi.toFixed(3)) : "",
      "KẾT LUẬN": r.icvi !== null ? (r.pass ? "Đạt" : "Cần rà soát") : "",
      "TỔNG HỢP GÓP Ý": notesMerged
    };
  });

  const validMeans = stats.map(r => r.mean).filter(v => v !== null);
  const validICVI = stats.map(r => r.icvi).filter(v => v !== null);
  if (stats.length && validICVI.length) {
    const overallMean = validMeans.reduce((a, b) => a + b, 0) / validMeans.length;
    const scviAve = validICVI.reduce((a, b) => a + b, 0) / validICVI.length;
    const scviUA = stats.filter(r => r.ua).length / stats.length;
    rows.push({
      "STT": "TỔNG HỢP",
      "TIẾNG ANH": `Ngưỡng đạt I-CVI: ${threshold.toFixed(2)}`,
      "TIẾNG VIỆT": `S-CVI/UA: ${scviUA.toFixed(3)}`,
      "SỐ CHUYÊN GIA": latestSubs.length,
      "ĐIỂM TB": Number(overallMean.toFixed(2)),
      "ĐỘ LỆCH CHUẨN (SD)": "",
      "SỐ CHỌN 3-4": "",
      "I-CVI": Number(scviAve.toFixed(3)),
      "KẾT LUẬN": `S-CVI/Ave | ${stats.filter(r => r.pass).length}/${stats.length} đạt`,
      "TỔNG HỢP GÓP Ý": ""
    });
  }
  return rows;
}

async function loadAllCoordinatorData() {
  const [cfgSnap, usersSnap, draftsSnap, histSnap] = await withTimeout(
    Promise.all([
      getDoc(doc(db, "beaton_meta", "expert_config")),
      getDocs(collection(db, "beaton_users")),
      getDocs(collection(db, "beaton_expert_drafts")),
      getDocs(collection(db, "beaton_expert_history"))
    ]),
    10000
  );

  if (cfgSnap.exists()) {
    configData = { ...configData, ...cfgSnap.data() };
    if (!Array.isArray(configData.items)) configData.items = [];
  }
  editableItems = JSON.parse(JSON.stringify(configData.items || []));
  applyToolNameToUI(configData.title);

  usersMap = new Map();
  usersSnap.forEach(d => usersMap.set(d.id, d.data()));

  draftsList = [];
  draftsSnap.forEach(d => draftsList.push({ id: d.id, ...d.data() }));

  historyList = [];
  histSnap.forEach(d => historyList.push({ id: d.id, ...d.data() }));
  historyList.sort((a, b) => tsToMs(b.submittedAt) - tsToMs(a.submittedAt));

  renderOverview();
  renderExpertsAndHistory();
  renderConfigEditor();
}

async function saveProfileDoc({ fullName, degree, specialty, org }) {
  const payload = {
    uid: currentUser.uid,
    email: currentUser.email,
    fullName,
    degree,
    specialty,
    org,
    workplace: org,
    displayName: formatDisplayName({ fullName, degree }),
    updatedAt: serverTimestamp()
  };
  await setDoc(doc(db, "beaton_users", currentUser.uid), payload, { merge: true });
  userProfile = payload;
  document.getElementById("user-display-name").textContent = payload.displayName || currentUser.email;
}

window.handleGoogleLogin = async () => {
  const errBox = document.getElementById("login-error");
  const btn = document.getElementById("google-login-btn");
  const btnText = document.getElementById("google-login-btn-text");
  errBox.classList.add("hidden");
  btn.disabled = true;
  btnText.textContent = "Đang xác thực...";
  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    console.error(err);
    errBox.textContent = err.code === "auth/popup-blocked"
      ? "Trình duyệt đã chặn cửa sổ đăng nhập Google. Vui lòng cho phép popup rồi thử lại."
      : "Đăng nhập Google không thành công. Vui lòng thử lại.";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btnText.textContent = "Đăng nhập bằng Google";
  }
};

window.handleLogout = async () => {
  await signOut(auth);
};

window.handleProfileSetupSubmit = async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("setup-error");
  const btn = document.getElementById("setup-submit-btn");
  errBox.classList.add("hidden");
  const fullName = document.getElementById("setup-name").value.trim();
  if (!fullName) {
    errBox.textContent = "Vui lòng nhập Họ và tên.";
    errBox.classList.remove("hidden");
    return;
  }
  btn.disabled = true;
  try {
    await saveProfileDoc({
      fullName,
      degree: document.getElementById("setup-degree").value.trim(),
      specialty: document.getElementById("setup-specialty").value.trim(),
      org: document.getElementById("setup-org").value.trim()
    });
    showScreen("workspace-wrapper");
    await loadAllCoordinatorData();
    showToast("Đã lưu thông tin điều phối viên.", "success");
  } catch (err) {
    console.error(err);
    errBox.textContent = "Không thể lưu thông tin.";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
};

window.openProfileEditModal = () => {
  document.getElementById("edit-profile-error").classList.add("hidden");
  document.getElementById("edit-profile-name").value = userProfile?.fullName || userProfile?.name || currentUser?.displayName || "";
  document.getElementById("edit-profile-degree").value = normalizeDegreeOption(userProfile?.degree || userProfile?.title || "");
  document.getElementById("edit-profile-specialty").value = getProfileSpecialty(userProfile);
  document.getElementById("edit-profile-org").value = getProfileOrg(userProfile);
  document.getElementById("edit-profile-email").value = currentUser?.email || "";
  openModal("profile-edit-modal");
};

window.handleProfileEditSubmit = async (e) => {
  e.preventDefault();
  const errBox = document.getElementById("edit-profile-error");
  const btn = document.getElementById("edit-profile-submit-btn");
  errBox.classList.add("hidden");
  const fullName = document.getElementById("edit-profile-name").value.trim();
  if (!fullName) {
    errBox.textContent = "Vui lòng nhập Họ và tên.";
    errBox.classList.remove("hidden");
    return;
  }
  btn.disabled = true;
  try {
    await saveProfileDoc({
      fullName,
      degree: document.getElementById("edit-profile-degree").value.trim(),
      specialty: document.getElementById("edit-profile-specialty").value.trim(),
      org: document.getElementById("edit-profile-org").value.trim()
    });
    closeModal("profile-edit-modal");
    showToast("Đã cập nhật thông tin cá nhân.", "success");
  } catch (err) {
    console.error(err);
    errBox.textContent = "Không thể lưu thông tin.";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
};

window.refreshAllData = async () => {
  try {
    await loadAllCoordinatorData();
    showToast("Đã làm mới dữ liệu.", "success");
  } catch (err) {
    console.error(err);
    showToast("Không thể tải dữ liệu từ Firestore.", "error");
  }
};

window.addItemRow = () => {
  editableItems.push({ id: genId(), en: "", vi: "" });
  renderConfigEditor();
};

window.fill24Blank = () => {
  while (editableItems.length < 24) {
    editableItems.push({ id: genId(), en: "", vi: "" });
  }
  renderConfigEditor();
  showToast(`Danh sách hiện có ${editableItems.length} mục.`, "info");
};

window.openPasteModal = () => {
  document.getElementById("paste-textarea").value = "";
  openModal("paste-modal");
};

window.applyPasteData = () => {
  const raw = document.getElementById("paste-textarea").value;
  const lines = raw.split(/\r?\n/).filter(l => l.trim().length > 0);
  const parsed = lines.map(line => {
    const cols = line.split("\t").map(c => c.trim());
    if (cols.length >= 3 && /^\d+$/.test(cols[0])) return { id: genId(), en: cols[1] || "", vi: cols[2] || "" };
    if (cols.length >= 2) return { id: genId(), en: cols[0] || "", vi: cols[1] || "" };
    return { id: genId(), en: cols[0] || "", vi: "" };
  });
  if (!parsed.length) {
    showToast("Không tìm thấy dòng hợp lệ.", "error");
    return;
  }
  editableItems = document.getElementById("chk-paste-replace").checked ? parsed : editableItems.concat(parsed);
  renderConfigEditor();
  closeModal("paste-modal");
  showToast(`Đã nạp ${parsed.length} mục. Nhấn "Lưu & Cập nhật ngay" để đồng bộ sang trang Chuyên gia.`, "success");
};

window.downloadTemplateExcel = () => {
  const sample = Array.from({ length: 24 }, (_, i) => ({ "STT": i + 1, "TIẾNG ANH": "", "TIẾNG VIỆT": "" }));
  const ws = XLSX.utils.json_to_sheet(sample);
  ws["!cols"] = [{ wch: 6 }, { wch: 45 }, { wch: 45 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "BoMuc");
  XLSX.writeFile(wb, `Mau_BoMuc_HoiDong_${todayISO()}.xlsx`);
};

window.saveConfig = async () => {
  const btn = document.getElementById("btn-save-config");
  const title = document.getElementById("cfg-title").value.trim() || DEFAULT_TOOL_NAME;
  const version = document.getElementById("cfg-version").value.trim() || "T-12";
  const isOpen = document.getElementById("cfg-is-open").checked;
  const cleanItems = editableItems
    .filter(it => String(it.en || "").trim() || String(it.vi || "").trim())
    .map(it => ({ id: it.id || genId(), en: String(it.en || "").trim(), vi: String(it.vi || "").trim() }));

  const payload = {
    title,
    version,
    isOpen,
    configVersion: (configData.configVersion || 0) + 1,
    items: cleanItems,
    updatedAt: serverTimestamp(),
    updatedBy: currentUser.email
  };
  btn.disabled = true;
  try {
    await setDoc(doc(db, "beaton_meta", "expert_config"), payload);
    configData = payload;
    editableItems = JSON.parse(JSON.stringify(cleanItems));
    applyToolNameToUI(configData.title);
    renderConfigEditor();
    renderOverview();
    renderExpertsAndHistory();
    showToast("Đã lưu và đồng bộ ngay sang trang Hội đồng chuyên gia.", "success");
  } catch (err) {
    console.error(err);
    showToast("Lỗi khi lưu cấu hình bộ công cụ.", "error");
  } finally {
    btn.disabled = false;
  }
};

window.exportCVIOnly = () => {
  const items = configData.items || [];
  const latestSubs = getLatestSubmissionsByExpert();
  const threshold = Number(document.getElementById("cvi-threshold-select").value || 0.78);
  const rows = buildCVISheetRows(items, latestSubs, threshold);
  const ws = XLSX.utils.json_to_sheet(rows.length ? rows : [{ "STT": "" }]);
  ws["!cols"] = [
    { wch: 10 }, { wch: 40 }, { wch: 40 },
    { wch: 14 }, { wch: 11 }, { wch: 16 }, { wch: 13 }, { wch: 11 }, { wch: 18 }, { wch: 48 }
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "TongHop_CVI");
  XLSX.writeFile(wb, `Bang_CVI_DiemTB_${todayISO()}.xlsx`);
};

window.exportFullExcel = () => {
  const items = configData.items || [];
  const latestSubs = getLatestSubmissionsByExpert();
  const threshold = Number(document.getElementById("cvi-threshold-select").value || 0.78);

  const s1Rows = latestSubs.map((sub, i) => ({
    "STT": i + 1,
    "HỌ TÊN": sub.profile?.displayName || formatDisplayName(sub.profile) || "",
    "EMAIL": sub.email || "",
    "CHUYÊN NGÀNH": getProfileSpecialty(sub.profile),
    "ĐƠN VỊ CÔNG TÁC": getProfileOrg(sub.profile),
    "PHIÊN BẢN": sub.version || "",
    "SỐ MỤC": sub.itemCount ?? items.length,
    "THỜI GIAN NỘP": formatDateTimeVN(sub.submittedAt)
  }));

  const s2Rows = buildCVISheetRows(items, latestSubs, threshold);

  const s3Rows = items.map((it, idx) => {
    const obj = { "STT": idx + 1, "TIẾNG ANH": it.en, "TIẾNG VIỆT": it.vi };
    latestSubs.forEach((sub, sIdx) => {
      const name = sub.profile?.displayName || formatDisplayName(sub.profile) || `CG${sIdx + 1}`;
      obj[`CG${sIdx + 1} (${name})`] = getScoreValue(sub.ratings, it.id) || "";
    });
    return obj;
  });

  const s4Rows = [];
  items.forEach((it, idx) => {
    latestSubs.forEach(sub => {
      const val = getScoreValue(sub.ratings, it.id);
      s4Rows.push({
        "STT MỤC": idx + 1,
        "CHUYÊN GIA": sub.profile?.displayName || formatDisplayName(sub.profile) || sub.email,
        "EMAIL": sub.email || "",
        "TIẾNG ANH": it.en,
        "TIẾNG VIỆT": it.vi,
        "ĐIỂM (1-4)": val || "",
        "MỨC ĐỘ PHÙ HỢP": val ? getLevelLabel(val) : "",
        "GÓP Ý CHỈNH SỬA": val <= 3 ? (sub.notes?.[it.id] || "") : ""
      });
    });
  });

  const s5Rows = historyList.map((sub, i) => ({
    "STT": i + 1,
    "MÃ BẢN NỘP": sub.id,
    "CHUYÊN GIA": sub.profile?.displayName || formatDisplayName(sub.profile) || sub.email,
    "EMAIL": sub.email || "",
    "PHIÊN BẢN": sub.version || "",
    "SỐ MỤC": sub.itemCount ?? (sub.itemsSnapshot?.length || 0),
    "THỜI GIAN NỘP": formatDateTimeVN(sub.submittedAt)
  }));

  const wb = XLSX.utils.book_new();
  const ws1 = XLSX.utils.json_to_sheet(s1Rows.length ? s1Rows : [{ "STT": "" }]);
  ws1["!cols"] = [{ wch: 6 }, { wch: 28 }, { wch: 28 }, { wch: 24 }, { wch: 30 }, { wch: 12 }, { wch: 10 }, { wch: 20 }];
  XLSX.utils.book_append_sheet(wb, ws1, "ThongTin_HoiDong");

  const ws2 = XLSX.utils.json_to_sheet(s2Rows.length ? s2Rows : [{ "STT": "" }]);
  ws2["!cols"] = [
    { wch: 10 }, { wch: 40 }, { wch: 40 },
    { wch: 14 }, { wch: 11 }, { wch: 16 }, { wch: 13 }, { wch: 11 }, { wch: 22 }, { wch: 48 }
  ];
  XLSX.utils.book_append_sheet(wb, ws2, "TongHop_CVI");

  const ws3 = XLSX.utils.json_to_sheet(s3Rows.length ? s3Rows : [{ "STT": "" }]);
  ws3["!cols"] = [{ wch: 6 }, { wch: 36 }, { wch: 36 }, ...Array(latestSubs.length).fill({ wch: 20 })];
  XLSX.utils.book_append_sheet(wb, ws3, "MaTran_Diem");

  const ws4 = XLSX.utils.json_to_sheet(s4Rows.length ? s4Rows : [{ "STT MỤC": "" }]);
  ws4["!cols"] = [{ wch: 8 }, { wch: 26 }, { wch: 26 }, { wch: 36 }, { wch: 36 }, { wch: 12 }, { wch: 18 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(wb, ws4, "ChiTiet_GopY");

  const ws5 = XLSX.utils.json_to_sheet(s5Rows.length ? s5Rows : [{ "STT": "" }]);
  ws5["!cols"] = [{ wch: 6 }, { wch: 24 }, { wch: 28 }, { wch: 26 }, { wch: 12 }, { wch: 10 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, ws5, "LichSu_Nop");

  XLSX.writeFile(wb, `TongHop_HoiDongChuyenGia_${todayISO()}.xlsx`);
};

document.getElementById("file-import-excel").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  try {
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: "array" });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
    if (!matrix.length) throw new Error("File rỗng");

    const header = matrix[0].map(normalizeHeader);
    let enIdx = header.findIndex(h => h.includes("tieng anh") || h === "english" || h === "en");
    let viIdx = header.findIndex(h => h.includes("tieng viet") || h === "vietnamese" || h === "vi");
    let startRow = 1;

    if (enIdx === -1 || viIdx === -1) {
      const hasHeaderText = Number.isNaN(Number(matrix[0][0])) || matrix[0][0] === "";
      startRow = hasHeaderText ? 1 : 0;
      const sample = matrix[startRow] || matrix[0];
      if (sample.length >= 3 && !Number.isNaN(Number(sample[0]))) {
        enIdx = 1;
        viIdx = 2;
      } else {
        enIdx = 0;
        viIdx = 1;
      }
    }

    const imported = [];
    for (let i = startRow; i < matrix.length; i++) {
      const row = matrix[i];
      const en = String(row[enIdx] ?? "").trim();
      const vi = String(row[viIdx] ?? "").trim();
      if (en || vi) imported.push({ id: genId(), en, vi });
    }
    if (!imported.length) {
      showToast("Không đọc được mục nào từ file Excel.", "error");
      return;
    }
    editableItems = imported;
    renderConfigEditor();
    showToast(`Đã nhập ${imported.length} mục từ ${file.name}. Nhấn "Lưu & Cập nhật ngay" để đồng bộ.`, "success");
  } catch (err) {
    console.error(err);
    showToast("Không thể đọc file Excel/CSV.", "error");
  } finally {
    e.target.value = "";
  }
});

document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll(".tab-btn").forEach(b => {
      const active = b === btn;
      b.className = active
        ? "tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-bold rounded-xl bg-sky-500 text-white transition"
        : "tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-xl text-sky-800 hover:bg-sky-50 transition";
    });
    ["overview", "experts", "items", "export"].forEach(id => {
      document.getElementById(`tab-${id}`).classList.toggle("hidden", id !== tab);
    });
  });
});

document.getElementById("cvi-threshold-select").addEventListener("change", renderOverview);
document.getElementById("chk-latest-only").addEventListener("change", renderExpertsAndHistory);

let authResolved = false;
setTimeout(() => {
  if (!authResolved) showScreen("login-screen");
}, 4000);

onAuthStateChanged(auth, async (user) => {
  authResolved = true;
  currentUser = user;
  if (!user) {
    showScreen("login-screen");
    return;
  }
  if (!isCoordinatorEmail(user.email)) {
    document.getElementById("denied-email").textContent = `Tài khoản ${user.email} không nằm trong danh sách điều phối viên.`;
    showScreen("denied-screen");
    return;
  }

  try {
    const snap = await withTimeout(getDoc(doc(db, "beaton_users", user.uid)), 6000);
    userProfile = snap.exists() ? snap.data() : null;
    const fullName = String(userProfile?.fullName || userProfile?.name || "").trim();

    if (!fullName) {
      document.getElementById("setup-name").value = user.displayName || "";
      document.getElementById("setup-degree").value = normalizeDegreeOption(userProfile?.degree || userProfile?.title || "");
      document.getElementById("setup-specialty").value = getProfileSpecialty(userProfile);
      document.getElementById("setup-org").value = getProfileOrg(userProfile);
      document.getElementById("setup-email").value = user.email || "";
      showScreen("profile-setup-screen");
      return;
    }

    document.getElementById("user-display-name").textContent = formatDisplayName(userProfile) || user.email;
    showScreen("workspace-wrapper");
    await loadAllCoordinatorData();
  } catch (err) {
    console.error(err);
    document.getElementById("user-display-name").textContent = user.displayName || user.email;
    showScreen("workspace-wrapper");
    showToast("Không thể tải đầy đủ dữ liệu từ Firestore. Kiểm tra firestore.rules và nhấn Tải lại.", "error");
  }
});
