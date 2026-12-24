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
  setDoc,
  addDoc,
  onSnapshot,
  collection,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

window.__EXPERT_BOOTED__ = true;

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

const SCORE_LEVELS = [
  { value: 1, label: "Không phù hợp" },
  { value: 2, label: "Ít phù hợp" },
  { value: 3, label: "Phù hợp" },
  { value: 4, label: "Rất phù hợp" }
];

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
  return SCORE_LEVELS.find(s => s.value === Number(val))?.label || "";
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatTimeVN(dateObj) {
  if (!dateObj) return "";
  const d = dateObj instanceof Date ? dateObj : (dateObj.toDate ? dateObj.toDate() : new Date(dateObj));
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleTimeString("vi-VN", { hour12: false });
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

function withTimeout(promise, ms = 6000) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error("TIMEOUT")), ms))
  ]);
}

function normalizeItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems.map((it, idx) => ({
    id: String(it?.id || `item_${idx + 1}`),
    en: String(it?.en ?? ""),
    vi: String(it?.vi ?? "")
  }));
}

function getScoreBtnClass(value, selected) {
  const base = "px-2 py-2 rounded-xl border text-center transition flex flex-col items-center justify-center gap-0.5 leading-tight disabled:opacity-60 disabled:cursor-not-allowed";
  if (!selected) {
    return `${base} bg-white border-sky-200 text-sky-950 hover:bg-sky-50 hover:border-sky-400`;
  }
  if (value === 1) return `${base} bg-rose-600 border-rose-700 text-white shadow-sm`;
  if (value === 2) return `${base} bg-amber-500 border-amber-600 text-white shadow-sm`;
  if (value === 3) return `${base} bg-sky-500 border-sky-600 text-white shadow-sm`;
  return `${base} bg-emerald-600 border-emerald-700 text-white shadow-sm`;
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
let workspaceRendered = false;
let configData = {
  title: DEFAULT_TOOL_NAME,
  configVersion: 1,
  isOpen: true,
  items: []
};
let lastConfigSignature = "";
let unsubConfig = null;

let draftState = {
  ratings: {},
  notes: {},
  itemSavedAt: {},
  status: "draft",
  lastSubmittedAt: null,
  lastSubmissionId: null
};
let isLockedBySubmission = false;
let activeFilter = "all";
let saveTimer = null;

function showScreen(id) {
  ["loading-screen", "login-screen", "profile-setup-screen", "workspace-wrapper"].forEach(s => {
    document.getElementById(s)?.classList.toggle("hidden", s !== id);
  });
}

function updateUserHeader(displayName, email) {
  document.getElementById("user-display-name").textContent = displayName || email || "—";
  document.getElementById("user-display-email").textContent = email || "";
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
  }, 3200);
}

function showConfirm({ title, message, okText = "Đồng ý", onConfirm }) {
  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-message").textContent = message;
  const okBtn = document.getElementById("confirm-ok-btn");
  okBtn.textContent = okText;
  okBtn.disabled = false;
  okBtn.onclick = async () => {
    okBtn.disabled = true;
    try {
      await onConfirm();
      closeModal("confirm-modal");
    } catch (err) {
      console.error(err);
      showToast("Thao tác thất bại. Vui lòng thử lại.", "error");
    } finally {
      okBtn.disabled = false;
    }
  };
  openModal("confirm-modal");
}

function autoResizeTextarea(el) {
  el.style.height = "auto";
  el.style.height = Math.max(70, el.scrollHeight) + "px";
}

function applyToolNameToUI(title) {
  const clean = String(title || "").trim() || DEFAULT_TOOL_NAME;
  document.title = `Hội đồng chuyên gia | ${clean}`;
  const h1 = document.getElementById("header-tool-name");
  const loginH1 = document.getElementById("login-tool-name");
  if (h1) h1.textContent = clean;
  if (loginH1) loginH1.textContent = clean;
}

function ensureWorkspaceShell() {
  if (workspaceRendered) return;
  const main = document.getElementById("app-content");
  main.innerHTML = `
    <div class="space-y-4">
      <!-- Banner báo lỗi kết nối -->
      <div id="runtime-error-banner" class="hidden p-4 rounded-2xl bg-rose-50 border border-rose-200 text-sm text-rose-800 flex flex-wrap items-center justify-between gap-3">
        <span id="runtime-error-text" class="font-medium"></span>
        <button type="button" onclick="retryLoadData()" class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition">
          Thử lại
        </button>
      </div>

      <!-- Cảnh báo đợt đánh giá đang khóa -->
      <div id="lock-banner" class="hidden p-4 rounded-2xl bg-amber-50 border border-amber-200 text-sm text-amber-900">
        <strong>Đợt đánh giá hiện đang tạm khóa bởi điều phối viên.</strong> Thầy/Cô vẫn có thể xem lại và xuất Excel kết quả đã chấm.
      </div>

      <!-- Thông báo đã gửi bản đánh giá -->
      <div id="submitted-banner" class="hidden p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900 flex flex-wrap items-center justify-between gap-3">
        <div>
          <span class="font-bold">Đã gửi bản đánh giá cho điều phối viên</span>
          <span id="submitted-at-text" class="ml-1.5 text-emerald-800"></span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <button type="button" onclick="openSubmittedPreviewModal()" class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-200 transition">
            Xem bản đánh giá đã gửi
          </button>
          <button id="unlock-revise-btn" type="button" onclick="handleUnlockRevise()" class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition">
            Chỉnh sửa &amp; Gửi bản đánh giá mới
          </button>
        </div>
      </div>

      <!-- Bảng hướng dẫn đánh giá -->
      <section class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
        <div class="bg-sky-100 text-sky-950 border-b border-sky-200 px-5 py-3 flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-bold">Hướng dẫn đánh giá mức độ phù hợp</h2>
          <div class="flex flex-wrap items-center gap-2">
            <a id="link-coordinator" href="./coordinator.html" class="hidden px-3 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition">
              Trang điều phối
            </a>
            <button type="button" onclick="openOriginalPreviewModal()" class="px-3 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition">
              Xem bản gốc
            </button>
            <button type="button" onclick="exportMyExcel()" class="px-3 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition">
              Xuất Excel
            </button>
          </div>
        </div>
        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-sm">
            <thead>
              <tr class="bg-sky-50 text-sky-950 border-b border-sky-200">
                <th class="px-3 py-2 text-center text-xs font-bold uppercase w-16 border-r border-sky-100">Điểm</th>
                <th class="px-3 py-2 text-left text-xs font-bold uppercase w-44 border-r border-sky-100">Mức độ</th>
                <th class="px-3 py-2 text-left text-xs font-bold uppercase">Ý nghĩa</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-sky-100 text-slate-700">
              <tr>
                <td class="px-3 py-2 text-center font-bold text-rose-600 border-r border-sky-100">1</td>
                <td class="px-3 py-2 font-semibold text-rose-700 border-r border-sky-100">Không phù hợp</td>
                <td class="px-3 py-2">Bản dịch sai nghĩa hoặc làm mất hoàn toàn nội dung của bản gốc; phải dịch lại.</td>
              </tr>
              <tr>
                <td class="px-3 py-2 text-center font-bold text-amber-600 border-r border-sky-100">2</td>
                <td class="px-3 py-2 font-semibold text-amber-700 border-r border-sky-100">Ít phù hợp</td>
                <td class="px-3 py-2">Truyền tải được một phần ý nghĩa nhưng còn sai lệch/mơ hồ; cần chỉnh sửa đáng kể.</td>
              </tr>
              <tr>
                <td class="px-3 py-2 text-center font-bold text-sky-600 border-r border-sky-100">3</td>
                <td class="px-3 py-2 font-semibold text-sky-700 border-r border-sky-100">Phù hợp</td>
                <td class="px-3 py-2">Truyền tải đúng ý nghĩa, chỉ cần chỉnh sửa nhỏ về từ ngữ hoặc cách diễn đạt.</td>
              </tr>
              <tr>
                <td class="px-3 py-2 text-center font-bold text-emerald-600 border-r border-sky-100">4</td>
                <td class="px-3 py-2 font-semibold text-emerald-700 border-r border-sky-100">Rất phù hợp</td>
                <td class="px-3 py-2">Tương đương hoàn toàn với bản gốc về ngữ nghĩa, ngữ dụng và văn hoá; không cần chỉnh sửa.</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Thanh tiến độ, lọc & nhảy nhanh -->
      <section class="bg-white rounded-2xl border border-sky-200 shadow-sm p-4 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-sky-100">
          <div class="flex flex-wrap items-center gap-1.5">
            <button type="button" data-filter="all" onclick="setFilter('all')" class="filter-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-500 text-white border border-sky-500 transition">Tất cả</button>
            <button type="button" data-filter="incomplete" onclick="setFilter('incomplete')" class="filter-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition">Chưa hoàn thành</button>
            <button type="button" data-filter="done" onclick="setFilter('done')" class="filter-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition">Đã hoàn thành</button>
            <button type="button" data-filter="revise" onclick="setFilter('revise')" class="filter-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition">Cần góp ý (1–3)</button>
          </div>
          <div class="flex flex-wrap items-center gap-2.5">
            <span id="save-status" class="text-xs text-sky-700 font-medium"></span>
            <span id="progress-summary" class="text-xs font-bold text-sky-950 bg-sky-50 px-2.5 py-1 rounded-lg border border-sky-200">0/0 mục hoàn thành</span>
            <button id="submit-eval-btn" type="button" onclick="handleSubmitClick()" class="px-4 py-2 text-xs font-bold rounded-xl bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-white shadow-sm transition">
              Gửi bản đánh giá cho điều phối viên
            </button>
          </div>
        </div>
        <div id="jump-nav-grid" class="flex flex-wrap gap-1.5"></div>
      </section>

      <!-- Trạng thái chưa công bố bộ mục -->
      <div id="empty-config-box" class="hidden bg-white rounded-2xl border border-sky-200 shadow-sm p-10 text-center space-y-1.5">
        <p class="text-base font-bold text-sky-950">Chưa có bộ mục nào được công bố</p>
        <p class="text-sm text-slate-600">Điều phối viên cần nhập và lưu danh sách mục đánh giá tại trang điều phối.</p>
      </div>

      <!-- Bảng đánh giá 4 cột -->
      <div id="table-wrapper" class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-sm">
            <thead>
              <tr class="bg-sky-100 text-sky-950 border-b border-sky-200">
                <th class="px-3 py-3 text-center text-xs font-bold uppercase tracking-wide border-r border-sky-200 w-16">STT</th>
                <th class="px-3 py-3 text-center text-xs font-bold uppercase tracking-wide border-r border-sky-200 w-[27%]">TIẾNG ANH</th>
                <th class="px-3 py-3 text-center text-xs font-bold uppercase tracking-wide border-r border-sky-200 w-[27%]">TIẾNG VIỆT</th>
                <th class="px-3 py-3 text-center text-xs font-bold uppercase tracking-wide">MỨC ĐỘ PHÙ HỢP</th>
              </tr>
            </thead>
            <tbody id="evaluation-tbody" class="divide-y divide-sky-100"></tbody>
          </table>
        </div>
      </div>

      <!-- Nút gửi cuối bảng -->
      <div id="bottom-submit-bar" class="hidden flex justify-end pt-1">
        <button id="submit-eval-btn-bottom" type="button" onclick="handleSubmitClick()" class="px-5 py-2.5 text-sm font-bold rounded-xl bg-sky-500 hover:bg-sky-600 disabled:opacity-50 text-white shadow-sm transition">
          Gửi bản đánh giá cho điều phối viên
        </button>
      </div>
    </div>
  `;
  workspaceRendered = true;
}

function showRuntimeError(msg) {
  ensureWorkspaceShell();
  document.getElementById("runtime-error-text").textContent = msg;
  document.getElementById("runtime-error-banner").classList.remove("hidden");
}

function hideRuntimeError() {
  document.getElementById("runtime-error-banner")?.classList.add("hidden");
}

function isReadOnly() {
  return isLockedBySubmission || configData.isOpen === false;
}

function getItemStatus(itemId) {
  const score = getScoreValue(draftState.ratings, itemId);
  if (!score) return "empty";
  if (score === 4) return "done";
  return String(draftState.notes[itemId] || "").trim().length > 0 ? "done" : "needs_note";
}

function updateProgressAndNav() {
  if (!workspaceRendered) return;
  const items = configData.items || [];
  const doneCount = items.filter(it => getItemStatus(it.id) === "done").length;
  document.getElementById("progress-summary").textContent = `${doneCount}/${items.length} mục hoàn thành`;

  const navGrid = document.getElementById("jump-nav-grid");
  navGrid.innerHTML = items.map((it, idx) => {
    const st = getItemStatus(it.id);
    const score = getScoreValue(draftState.ratings, it.id);
    let tone = "bg-white border-sky-200 text-sky-900 hover:bg-sky-50 hover:border-sky-400";
    if (st === "done") tone = "bg-sky-500 border-sky-600 text-white";
    else if (st === "needs_note") tone = "bg-amber-100 border-amber-400 text-amber-900 ring-1 ring-rose-500";
    else if (score >= 1 && score <= 3) tone = "bg-amber-50 border-amber-300 text-amber-900";
    return `<button type="button" class="min-w-[2.1rem] h-8 px-1.5 rounded-lg border text-xs font-semibold transition ${tone}" data-jump="${escapeHtml(it.id)}">${idx + 1}</button>`;
  }).join("");

  navGrid.querySelectorAll("[data-jump]").forEach(btn => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.jump;
      if (activeFilter !== "all") setFilter("all");
      document.getElementById(`item-row-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  });

  const disabled = isReadOnly() || items.length === 0;
  document.getElementById("submit-eval-btn").disabled = disabled;
  const bottomBtn = document.getElementById("submit-eval-btn-bottom");
  if (bottomBtn) bottomBtn.disabled = disabled;
}

function setFilter(filterKey) {
  activeFilter = filterKey;
  document.querySelectorAll(".filter-btn").forEach(btn => {
    const active = btn.dataset.filter === filterKey;
    btn.className = active
      ? "filter-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-500 text-white border border-sky-500 transition"
      : "filter-btn px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition";
  });
  renderTable();
}
window.setFilter = setFilter;

function renderBanners() {
  ensureWorkspaceShell();
  applyToolNameToUI(configData.title);
  document.getElementById("link-coordinator")?.classList.toggle("hidden", !isCoordinatorEmail(currentUser?.email));
  document.getElementById("lock-banner").classList.toggle("hidden", configData.isOpen !== false);
  const subBanner = document.getElementById("submitted-banner");
  if (isLockedBySubmission) {
    subBanner.classList.remove("hidden");
    document.getElementById("submitted-at-text").textContent = draftState.lastSubmittedAt
      ? `(lúc ${formatDateTimeVN(draftState.lastSubmittedAt)})`
      : "";
  } else {
    subBanner.classList.add("hidden");
  }
  document.getElementById("unlock-revise-btn").classList.toggle("hidden", configData.isOpen === false);
}

function renderTable() {
  ensureWorkspaceShell();
  const activeEl = document.activeElement;
  const activeNoteId = activeEl?.dataset?.noteItem || null;
  const selStart = activeNoteId ? activeEl.selectionStart : null;
  const selEnd = activeNoteId ? activeEl.selectionEnd : null;

  const items = configData.items || [];
  const emptyBox = document.getElementById("empty-config-box");
  const tableWrap = document.getElementById("table-wrapper");
  const bottomBar = document.getElementById("bottom-submit-bar");
  const tbody = document.getElementById("evaluation-tbody");

  if (!items.length) {
    emptyBox.classList.remove("hidden");
    tableWrap.classList.add("hidden");
    bottomBar.classList.add("hidden");
    updateProgressAndNav();
    return;
  }
  emptyBox.classList.add("hidden");
  tableWrap.classList.remove("hidden");
  bottomBar.classList.toggle("hidden", isReadOnly());

  const readOnly = isReadOnly();
  const filtered = items.map((it, idx) => ({ it, idx })).filter(({ it }) => {
    const st = getItemStatus(it.id);
    const score = getScoreValue(draftState.ratings, it.id);
    if (activeFilter === "incomplete") return st !== "done";
    if (activeFilter === "done") return st === "done";
    if (activeFilter === "revise") return score >= 1 && score <= 3;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-sm text-slate-500">Không có mục nào trong bộ lọc này.</td></tr>`;
    updateProgressAndNav();
    return;
  }

  tbody.innerHTML = filtered.map(({ it, idx }) => {
    const score = getScoreValue(draftState.ratings, it.id);
    const note = draftState.notes[it.id] || "";
    const savedAt = draftState.itemSavedAt[it.id] || "";
    const st = getItemStatus(it.id);
    const showNoteBox = score >= 1 && score <= 3;
    const missingNote = showNoteBox && String(note).trim().length === 0;

    const scoreBtns = SCORE_LEVELS.map(lvl => `
      <button
        type="button"
        class="score-choice ${getScoreBtnClass(lvl.value, score === lvl.value)}"
        data-item="${escapeHtml(it.id)}"
        data-val="${lvl.value}"
        ${readOnly ? "disabled" : ""}
      >
        <span class="text-sm font-bold">${lvl.value}</span>
        <span class="text-[11px] font-medium">${lvl.label}</span>
      </button>
    `).join("");

    return `
      <tr id="item-row-${escapeHtml(it.id)}" class="${st === "done" ? "bg-white" : "bg-amber-50/40"} hover:bg-sky-50/40 transition-colors">
        <td class="px-3 py-3 text-center align-middle border-r border-sky-100">
          <div class="text-sm font-bold text-sky-950">${idx + 1}</div>
          <div id="stamp-${escapeHtml(it.id)}" class="text-[11px] font-mono text-sky-600 mt-1">${escapeHtml(savedAt)}</div>
        </td>
        <td class="px-3 py-3 align-middle border-r border-sky-100 text-sm text-slate-700 leading-relaxed whitespace-pre-wrap">${escapeHtml(it.en)}</td>
        <td class="px-3 py-3 align-middle border-r border-sky-100 text-sm font-medium text-sky-950 leading-relaxed whitespace-pre-wrap">${escapeHtml(it.vi)}</td>
        <td class="px-3 py-3 align-middle">
          <div class="grid grid-cols-2 sm:grid-cols-4 gap-1.5">${scoreBtns}</div>
          <div id="note-box-${escapeHtml(it.id)}" class="${showNoteBox ? "" : "hidden "}mt-2.5 space-y-1">
            <label class="block text-xs font-semibold text-sky-950">
              Góp ý chỉnh sửa <span class="text-rose-600">*</span>
            </label>
            <textarea
              class="note-input w-full px-3 py-2 text-sm rounded-xl border resize-none overflow-hidden ${missingNote ? "border-rose-300 bg-rose-50/30" : "border-sky-200 bg-white"} focus:ring-2 focus:ring-sky-400 focus:border-sky-400 outline-none disabled:bg-slate-50 disabled:text-slate-600 text-sky-950"
              data-note-item="${escapeHtml(it.id)}"
              ${readOnly ? "disabled" : ""}
            >${escapeHtml(note)}</textarea>
            <div id="note-req-${escapeHtml(it.id)}" class="${missingNote ? "" : "hidden "}text-xs text-rose-600 font-medium">
              Vui lòng nhập góp ý chỉnh sửa khi chọn mức 1–3.
            </div>
          </div>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll(".score-choice").forEach(btn => {
    btn.addEventListener("click", () => {
      if (isReadOnly()) return;
      const itemId = btn.dataset.item;
      const val = Number(btn.dataset.val);
      draftState.ratings[itemId] = val;
      const stamp = formatTimeVN(new Date());
      draftState.itemSavedAt[itemId] = stamp;

      btn.parentElement.querySelectorAll(".score-choice").forEach(sb => {
        const sbVal = Number(sb.dataset.val);
        sb.className = `score-choice ${getScoreBtnClass(sbVal, sbVal === val)}`;
      });

      const noteBox = document.getElementById(`note-box-${itemId}`);
      const noteReq = document.getElementById(`note-req-${itemId}`);
      const ta = noteBox?.querySelector("textarea");
      if (val <= 3) {
        noteBox?.classList.remove("hidden");
        const emptyNote = String(draftState.notes[itemId] || "").trim().length === 0;
        noteReq?.classList.toggle("hidden", !emptyNote);
        if (ta) {
          ta.classList.toggle("border-rose-300", emptyNote);
          ta.classList.toggle("bg-rose-50/30", emptyNote);
          ta.classList.toggle("border-sky-200", !emptyNote);
          ta.classList.toggle("bg-white", !emptyNote);
          autoResizeTextarea(ta);
          if (emptyNote) ta.focus();
        }
      } else {
        noteBox?.classList.add("hidden");
      }

      const row = document.getElementById(`item-row-${itemId}`);
      if (row) {
        row.className = `${getItemStatus(itemId) === "done" ? "bg-white" : "bg-amber-50/40"} hover:bg-sky-50/40 transition-colors`;
      }
      const stampEl = document.getElementById(`stamp-${itemId}`);
      if (stampEl) stampEl.textContent = stamp;

      updateProgressAndNav();
      scheduleDraftSave();
    });
  });

  tbody.querySelectorAll(".note-input").forEach(ta => {
    autoResizeTextarea(ta);
    ta.addEventListener("input", () => {
      autoResizeTextarea(ta);
      const itemId = ta.dataset.noteItem;
      draftState.notes[itemId] = ta.value;
      const stamp = formatTimeVN(new Date());
      draftState.itemSavedAt[itemId] = stamp;

      const emptyNote = ta.value.trim().length === 0;
      ta.classList.toggle("border-rose-300", emptyNote);
      ta.classList.toggle("bg-rose-50/30", emptyNote);
      ta.classList.toggle("border-sky-200", !emptyNote);
      ta.classList.toggle("bg-white", !emptyNote);

      const noteReq = document.getElementById(`note-req-${itemId}`);
      if (noteReq) noteReq.classList.toggle("hidden", !emptyNote);

      const row = document.getElementById(`item-row-${itemId}`);
      if (row) {
        row.className = `${getItemStatus(itemId) === "done" ? "bg-white" : "bg-amber-50/40"} hover:bg-sky-50/40 transition-colors`;
      }
      const stampEl = document.getElementById(`stamp-${itemId}`);
      if (stampEl) stampEl.textContent = stamp;

      updateProgressAndNav();
      scheduleDraftSave();
    });
  });

  if (activeNoteId) {
    const restored = Array.from(tbody.querySelectorAll("textarea[data-note-item]"))
      .find(el => el.dataset.noteItem === activeNoteId);
    if (restored && !restored.closest(".hidden")) {
      restored.focus();
      if (selStart !== null && selEnd !== null) restored.setSelectionRange(selStart, selEnd);
    }
  }

  updateProgressAndNav();
}

function scheduleDraftSave() {
  if (!currentUser || isReadOnly()) return;
  const el = document.getElementById("save-status");
  if (el) el.textContent = "Đang lưu...";
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => persistDraftNow(), 600);
}

function buildProfileSnapshot() {
  const p = userProfile || {};
  const fullName = String(p.fullName || p.name || "").trim();
  const degree = String(p.degree || p.title || "").trim();
  const specialty = getProfileSpecialty(p);
  const org = getProfileOrg(p);
  return {
    fullName,
    degree,
    specialty,
    org,
    workplace: org,
    displayName: formatDisplayName({ fullName, degree })
  };
}

async function persistDraftNow() {
  if (!currentUser || isReadOnly()) return;
  try {
    await setDoc(doc(db, "beaton_expert_drafts", currentUser.uid), {
      uid: currentUser.uid,
      email: currentUser.email,
      profile: buildProfileSnapshot(),
      configVersion: configData.configVersion || 1,
      ratings: draftState.ratings,
      notes: draftState.notes,
      itemSavedAt: draftState.itemSavedAt,
      status: "draft",
      updatedAt: serverTimestamp()
    }, { merge: true });
    const el = document.getElementById("save-status");
    if (el) el.textContent = `Đã lưu lúc ${formatTimeVN(new Date())}`;
  } catch (err) {
    console.error(err);
    const el = document.getElementById("save-status");
    if (el) el.textContent = "Lỗi lưu tự động";
    showToast("Không thể lưu tự động lên hệ thống.", "error");
  }
}

function subscribeRealtimeConfig() {
  if (unsubConfig) {
    unsubConfig();
    unsubConfig = null;
  }
  let initialLoaded = false;
  unsubConfig = onSnapshot(
    doc(db, "beaton_meta", "expert_config"),
    (snap) => {
      hideRuntimeError();
      const raw = snap.exists() ? snap.data() : {};
      const incoming = {
        title: raw.title || DEFAULT_TOOL_NAME,
        configVersion: raw.configVersion || 1,
        isOpen: raw.isOpen !== false,
        items: normalizeItems(raw.items)
      };

      const sig = JSON.stringify({
        title: incoming.title,
        isOpen: incoming.isOpen,
        items: incoming.items
      });
      if (sig === lastConfigSignature && initialLoaded) return;

      configData = incoming;
      lastConfigSignature = sig;
      renderBanners();
      renderTable();

      if (initialLoaded) {
        showToast("Bộ công cụ vừa được điều phối viên cập nhật.", "info");
      }
      initialLoaded = true;
    },
    (err) => {
      console.error("Config snapshot error:", err);
      showRuntimeError("Không thể đồng bộ bộ mục từ Firestore (kiểm tra kết nối mạng hoặc firestore.rules).");
    }
  );
}

async function loadUserDraft() {
  try {
    const draftSnap = await withTimeout(getDoc(doc(db, "beaton_expert_drafts", currentUser.uid)), 6000);
    if (draftSnap.exists()) {
      const d = draftSnap.data();
      draftState = {
        ratings: d.ratings || {},
        notes: d.notes || {},
        itemSavedAt: d.itemSavedAt || {},
        status: d.status || "draft",
        lastSubmittedAt: d.lastSubmittedAt || null,
        lastSubmissionId: d.lastSubmissionId || null
      };
      isLockedBySubmission = d.status === "submitted";
      const el = document.getElementById("save-status");
      if (el) el.textContent = d.updatedAt ? `Lưu gần nhất: ${formatDateTimeVN(d.updatedAt)}` : "";
    } else {
      draftState = { ratings: {}, notes: {}, itemSavedAt: {}, status: "draft", lastSubmittedAt: null, lastSubmissionId: null };
      isLockedBySubmission = false;
      const el = document.getElementById("save-status");
      if (el) el.textContent = "";
    }
  } catch (err) {
    console.error("Draft load error:", err);
    showRuntimeError("Không thể tải bản nháp đã lưu. Nhấn Thử lại để đồng bộ.");
  }
  renderBanners();
  renderTable();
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
  updateUserHeader(payload.displayName, currentUser.email);
}

window.retryLoadData = async () => {
  hideRuntimeError();
  if (!currentUser) return;
  subscribeRealtimeConfig();
  await loadUserDraft();
};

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
  clearTimeout(saveTimer);
  if (unsubConfig) { unsubConfig(); unsubConfig = null; }
  lastConfigSignature = "";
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
    ensureWorkspaceShell();
    showScreen("workspace-wrapper");
    subscribeRealtimeConfig();
    await loadUserDraft();
    showToast("Đã lưu thông tin chuyên gia.", "success");
  } catch (err) {
    console.error(err);
    errBox.textContent = "Không thể lưu thông tin. Kiểm tra kết nối hoặc quyền Firestore.";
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
    if (!isReadOnly()) scheduleDraftSave();
  } catch (err) {
    console.error(err);
    errBox.textContent = "Không thể lưu thông tin. Vui lòng thử lại.";
    errBox.classList.remove("hidden");
  } finally {
    btn.disabled = false;
  }
};

window.openOriginalPreviewModal = () => {
  const items = configData.items || [];
  const body = document.getElementById("original-preview-modal-body");
  if (!items.length) {
    body.innerHTML = `<p class="text-sm text-slate-600 text-center py-6">Chưa có mục nào được công bố.</p>`;
  } else {
    body.innerHTML = `
      <div class="bg-white rounded-2xl border border-sky-200 overflow-hidden shadow-sm">
        <div class="overflow-x-auto">
          <table class="w-full border-collapse text-sm">
            <thead>
              <tr class="bg-sky-100 text-sky-950 border-b border-sky-200">
                <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-16 border-r border-sky-200">STT</th>
                <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-200">TIẾNG ANH</th>
                <th class="px-3 py-2.5 text-left text-xs font-bold uppercase">TIẾNG VIỆT</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-sky-100">
              ${items.map((it, i) => `
                <tr>
                  <td class="px-3 py-2.5 text-center font-bold text-sky-950 border-r border-sky-100">${i + 1}</td>
                  <td class="px-3 py-2.5 text-slate-700 whitespace-pre-wrap border-r border-sky-100">${escapeHtml(it.en)}</td>
                  <td class="px-3 py-2.5 font-medium text-sky-950 whitespace-pre-wrap">${escapeHtml(it.vi)}</td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>
    `;
  }
  openModal("original-preview-modal");
};

window.openSubmittedPreviewModal = () => {
  const items = configData.items || [];
  document.getElementById("submitted-preview-modal-title").textContent =
    `Bản đánh giá đã gửi — ${formatDisplayName(userProfile) || currentUser?.email || ""}`;
  document.getElementById("submitted-preview-modal-body").innerHTML = `
    <div class="bg-white rounded-2xl border border-sky-200 overflow-hidden shadow-sm">
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-sm">
          <thead>
            <tr class="bg-sky-100 text-sky-950 border-b border-sky-200">
              <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-14 border-r border-sky-200">STT</th>
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-200">TIẾNG ANH</th>
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-200">TIẾNG VIỆT</th>
              <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-40 border-r border-sky-200">MỨC ĐỘ PHÙ HỢP</th>
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase">GÓP Ý CHỈNH SỬA</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-sky-100">
            ${items.map((it, i) => {
              const score = getScoreValue(draftState.ratings, it.id);
              const note = score <= 3 ? (draftState.notes[it.id] || "") : "";
              return `
                <tr>
                  <td class="px-3 py-2.5 text-center font-bold text-sky-950 border-r border-sky-100">${i + 1}</td>
                  <td class="px-3 py-2.5 text-slate-700 whitespace-pre-wrap border-r border-sky-100">${escapeHtml(it.en)}</td>
                  <td class="px-3 py-2.5 font-medium text-sky-950 whitespace-pre-wrap border-r border-sky-100">${escapeHtml(it.vi)}</td>
                  <td class="px-3 py-2.5 text-center font-bold text-sky-950 border-r border-sky-100">${score ? `${score} - ${getLevelLabel(score)}` : "—"}</td>
                  <td class="px-3 py-2.5 text-slate-700 whitespace-pre-wrap">${escapeHtml(note)}</td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
  openModal("submitted-preview-modal");
};

window.handleUnlockRevise = async () => {
  isLockedBySubmission = false;
  draftState.status = "draft";
  renderBanners();
  renderTable();
  await persistDraftNow();
  showToast("Đã mở khóa chỉnh sửa. Bản đánh giá đã gửi trước đó vẫn được lưu nguyên vẹn.", "info");
};

window.handleSubmitClick = () => {
  const items = configData.items || [];
  if (!items.length) return;

  const missingScore = [];
  const missingNote = [];
  items.forEach((it, idx) => {
    const st = getItemStatus(it.id);
    if (st === "empty") missingScore.push(idx + 1);
    else if (st === "needs_note") missingNote.push(idx + 1);
  });

  if (missingScore.length > 0 || missingNote.length > 0) {
    const parts = [];
    if (missingScore.length) parts.push(`Chưa chấm điểm ở mục: ${missingScore.join(", ")}`);
    if (missingNote.length) parts.push(`Chưa nhập góp ý chỉnh sửa (mức 1–3) ở mục: ${missingNote.join(", ")}`);
    showToast(parts.join(" | "), "error");
    setFilter("incomplete");
    const firstIdx = Math.min(...missingScore, ...missingNote) - 1;
    document.getElementById(`item-row-${items[firstIdx].id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }

  const reviseCount = items.filter(it => {
    const s = getScoreValue(draftState.ratings, it.id);
    return s >= 1 && s <= 3;
  }).length;

  showConfirm({
    title: "Xác nhận gửi bản đánh giá",
    message: `Thầy/Cô đã hoàn thành ${items.length}/${items.length} mục${reviseCount ? ` (trong đó ${reviseCount} mục có góp ý chỉnh sửa)` : ""}.\nSau khi gửi, bản đánh giá này sẽ được lưu vĩnh viễn vào lịch sử hệ thống.`,
    okText: "Xác nhận gửi",
    onConfirm: async () => {
      clearTimeout(saveTimer);
      const profileSnap = buildProfileSnapshot();
      const itemsSnapshot = items.map((it, idx) => ({
        id: it.id,
        stt: idx + 1,
        en: it.en,
        vi: it.vi
      }));

      const cleanRatings = {};
      const cleanNotes = {};
      items.forEach(it => {
        const s = getScoreValue(draftState.ratings, it.id);
        cleanRatings[it.id] = s;
        cleanNotes[it.id] = s <= 3 ? String(draftState.notes[it.id] || "").trim() : "";
      });

      const submissionPayload = {
        uid: currentUser.uid,
        email: currentUser.email,
        profile: profileSnap,
        projectTitle: configData.title || "",
        configVersion: configData.configVersion || 1,
        itemCount: itemsSnapshot.length,
        itemsSnapshot,
        ratings: cleanRatings,
        notes: cleanNotes,
        submittedAt: serverTimestamp()
      };

      const docRef = await addDoc(collection(db, "beaton_expert_history"), submissionPayload);
      await setDoc(doc(db, "beaton_expert_drafts", currentUser.uid), {
        uid: currentUser.uid,
        email: currentUser.email,
        profile: profileSnap,
        configVersion: configData.configVersion || 1,
        ratings: cleanRatings,
        notes: cleanNotes,
        itemSavedAt: draftState.itemSavedAt,
        status: "submitted",
        lastSubmissionId: docRef.id,
        lastSubmittedAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: true });

      draftState.ratings = cleanRatings;
      draftState.notes = cleanNotes;
      draftState.status = "submitted";
      draftState.lastSubmissionId = docRef.id;
      draftState.lastSubmittedAt = new Date();
      isLockedBySubmission = true;

      renderBanners();
      renderTable();
      const el = document.getElementById("save-status");
      if (el) el.textContent = `Đã gửi lúc ${formatTimeVN(new Date())}`;
      showToast("Đã gửi bản đánh giá thành công!", "success");
    }
  });
};

window.exportMyExcel = () => {
  const items = configData.items || [];
  if (!items.length) {
    showToast("Chưa có dữ liệu mục để xuất.", "error");
    return;
  }
  const rows = items.map((it, idx) => {
    const score = getScoreValue(draftState.ratings, it.id);
    return {
      "STT": idx + 1,
      "TIẾNG ANH": it.en,
      "TIẾNG VIỆT": it.vi,
      "ĐIỂM (1-4)": score || "",
      "MỨC ĐỘ PHÙ HỢP": score ? getLevelLabel(score) : "",
      "GÓP Ý CHỈNH SỬA": score <= 3 ? (draftState.notes[it.id] || "") : ""
    };
  });
  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [{ wch: 6 }, { wch: 42 }, { wch: 42 }, { wch: 12 }, { wch: 18 }, { wch: 40 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "DanhGia");
  const safeName = (formatDisplayName(userProfile) || currentUser?.email || "ChuyenGia")
    .replace(/[^a-zA-Z0-9\u00C0-\u024F\u1EA0-\u1EF9 ]/g, "")
    .trim()
    .replace(/\s+/g, "_");
  XLSX.writeFile(wb, `BanDanhGia_${safeName}_${todayISO()}.xlsx`);
};

let authResolved = false;
setTimeout(() => {
  if (!authResolved) showScreen("login-screen");
}, 4000);

onAuthStateChanged(auth, async (user) => {
  authResolved = true;
  currentUser = user;
  if (unsubConfig) { unsubConfig(); unsubConfig = null; }
  lastConfigSignature = "";

  if (!user) {
    showScreen("login-screen");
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

    updateUserHeader(formatDisplayName(userProfile), user.email);
    ensureWorkspaceShell();
    showScreen("workspace-wrapper");
    subscribeRealtimeConfig();
    await loadUserDraft();
  } catch (err) {
    console.error("Auth init error:", err);
    updateUserHeader(user.displayName, user.email);
    ensureWorkspaceShell();
    showScreen("workspace-wrapper");
    subscribeRealtimeConfig();
    showRuntimeError(
      err.message === "TIMEOUT"
        ? "Kết nối tới Firestore chậm hơn bình thường. Nhấn Thử lại để đồng bộ hồ sơ và bản nháp."
        : "Không thể đọc dữ liệu Firestore (kiểm tra đã khởi tạo Firestore và Publish firestore.rules chưa)."
    );
  }
});
