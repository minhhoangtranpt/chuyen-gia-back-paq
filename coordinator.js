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
  onSnapshot,
  collection,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

window.__COORD_BOOTED__ = true;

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
let workspaceRendered = false;
let activeTab = "overview";
let configData = {
  title: DEFAULT_TOOL_NAME,
  configVersion: 1,
  isOpen: true,
  items: []
};
let editableItems = [];
let usersMap = new Map();
let draftsList = [];
let historyList = [];
let activeUnsubs = [];

function clearSubscriptions() {
  activeUnsubs.forEach(fn => {
    try { fn(); } catch {}
  });
  activeUnsubs = [];
}

function showScreen(id) {
  ["loading-screen", "login-screen", "denied-screen", "profile-setup-screen", "workspace-wrapper"].forEach(s => {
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
  }, 3300);
}

function showConfirm({ title, message, okText = "Đồng ý", danger = false, onConfirm }) {
  document.getElementById("confirm-title").textContent = title;
  document.getElementById("confirm-message").textContent = message;
  const okBtn = document.getElementById("confirm-ok-btn");
  okBtn.textContent = okText;
  okBtn.disabled = false;
  okBtn.className = danger
    ? "px-4 py-2 text-xs font-semibold rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white transition"
    : "px-4 py-2 text-xs font-semibold rounded-lg bg-sky-500 hover:bg-sky-600 disabled:opacity-60 text-white transition";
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

function ensureWorkspaceShell() {
  if (workspaceRendered) return;
  const main = document.getElementById("app-content");
  main.innerHTML = `
    <div class="space-y-4">
      <!-- Thanh điều hướng Tabs -->
      <div class="bg-white rounded-2xl border border-sky-200 shadow-sm px-3 py-2 flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-1.5">
          <button type="button" data-tab="overview" onclick="switchTab('overview')" class="tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-bold rounded-xl bg-sky-500 text-white transition">Tổng quan &amp; CVI</button>
          <button type="button" data-tab="experts" onclick="switchTab('experts')" class="tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-xl text-sky-800 hover:bg-sky-50 transition">Thành viên &amp; Bản đánh giá</button>
          <button type="button" data-tab="items" onclick="switchTab('items')" class="tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-xl text-sky-800 hover:bg-sky-50 transition">Chỉnh sửa bộ công cụ &amp; mục</button>
          <button type="button" data-tab="export" onclick="switchTab('export')" class="tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-xl text-sky-800 hover:bg-sky-50 transition">Xuất báo cáo Excel</button>
        </div>
        <a href="./expert.html" class="px-3 py-1.5 text-xs font-semibold rounded-xl bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 transition">
          Trang chuyên gia
        </a>
      </div>

      <!-- TAB 1: TỔNG QUAN & CVI -->
      <section id="tab-overview" class="space-y-4">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div class="bg-white rounded-2xl border border-sky-200 shadow-sm p-4">
            <div class="text-xs font-semibold text-sky-700">Chuyên gia đã gửi / Đang chấm</div>
            <div id="kpi-experts" class="text-2xl font-extrabold text-sky-950 mt-1">0 / 0</div>
          </div>
          <div class="bg-white rounded-2xl border border-sky-200 shadow-sm p-4">
            <div class="text-xs font-semibold text-sky-700">Số mục đang đánh giá</div>
            <div id="kpi-item-count" class="text-2xl font-extrabold text-sky-950 mt-1">0</div>
          </div>
          <div class="bg-white rounded-2xl border border-sky-200 shadow-sm p-4">
            <div class="text-xs font-semibold text-sky-700">Điểm trung bình toàn bộ (1–4)</div>
            <div id="kpi-mean" class="text-2xl font-extrabold text-sky-950 mt-1">—</div>
          </div>
          <div class="bg-white rounded-2xl border border-sky-200 shadow-sm p-4">
            <div class="text-xs font-semibold text-sky-700">S-CVI/Ave &nbsp;/&nbsp; S-CVI/UA</div>
            <div id="kpi-scvi" class="text-2xl font-extrabold text-sky-950 mt-1">—</div>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm px-5 py-3.5">
          <div id="scvi-breakdown" class="flex flex-wrap gap-x-6 gap-y-1.5 text-sm text-sky-950"></div>
        </div>

        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="bg-sky-100 text-sky-950 border-b border-sky-200">
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-14 border-r border-sky-200">STT</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-[26%] border-r border-sky-200">TIẾNG ANH</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-[26%] border-r border-sky-200">TIẾNG VIỆT</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-20 border-r border-sky-200">Số CG</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-28 border-r border-sky-200">Điểm TB (±SD)</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-24 border-r border-sky-200">Chọn 3–4</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-24 border-r border-sky-200">I-CVI</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-20">Chi tiết</th>
                </tr>
              </thead>
              <tbody id="cvi-tbody" class="divide-y divide-sky-100"></tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- TAB 2: THÀNH VIÊN & BẢN ĐÁNH GIÁ -->
      <section id="tab-experts" class="hidden space-y-4">
        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <label class="flex items-center gap-2 cursor-pointer text-sm font-semibold text-sky-950">
            <input id="chk-latest-only" type="checkbox" checked class="w-4 h-4 rounded accent-sky-500" />
            Chỉ hiển thị bản đánh giá mới nhất của mỗi chuyên gia
          </label>
          <div id="expert-stats-line" class="text-xs sm:text-sm font-medium text-sky-800"></div>
        </div>

        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
          <div class="bg-sky-100 text-sky-950 border-b border-sky-200 px-5 py-3">
            <h2 class="text-sm font-bold">Danh sách chuyên gia đã đăng nhập</h2>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="bg-sky-50 text-sky-950 border-b border-sky-200">
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-14 border-r border-sky-100">STT</th>
                  <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-100">Chuyên gia</th>
                  <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-100">Chuyên ngành</th>
                  <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-100">Đơn vị công tác</th>
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase border-r border-sky-100">Trạng thái</th>
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase border-r border-sky-100">Tiến độ</th>
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase">Cập nhật gần nhất</th>
                </tr>
              </thead>
              <tbody id="roster-tbody" class="divide-y divide-sky-100"></tbody>
            </table>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
          <div class="bg-sky-100 text-sky-950 border-b border-sky-200 px-5 py-3">
            <h2 class="text-sm font-bold">Lịch sử bản đánh giá chính thức (không thể xóa)</h2>
          </div>
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="bg-sky-50 text-sky-950 border-b border-sky-200">
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-14 border-r border-sky-100">STT</th>
                  <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-100">Chuyên gia</th>
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase border-r border-sky-100">Số mục</th>
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase border-r border-sky-100">Điểm TB</th>
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase border-r border-sky-100">Thời gian gửi</th>
                  <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-20">Xem</th>
                </tr>
              </thead>
              <tbody id="history-tbody" class="divide-y divide-sky-100"></tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- TAB 3: CHỈNH SỬA BỘ CÔNG CỤ & MỤC -->
      <section id="tab-items" class="hidden space-y-4">
        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm p-5 space-y-4">
          <div>
            <label for="cfg-title" class="block text-xs font-semibold text-sky-950 mb-1.5">Tên bộ công cụ (tự đồng bộ lên Header trang Điều phối &amp; Chuyên gia)</label>
            <input id="cfg-title" type="text" class="w-full px-3.5 py-2.5 text-sm rounded-xl border border-sky-200 focus:ring-2 focus:ring-sky-400 focus:border-sky-400 outline-none bg-white text-sky-950" />
          </div>

          <div class="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-sky-100">
            <label class="flex items-center gap-2 cursor-pointer text-sm font-semibold text-sky-950">
              <input id="cfg-is-open" type="checkbox" class="w-4 h-4 rounded accent-sky-500" />
              Đang mở cho hội đồng chuyên gia chấm điểm
            </label>
            <div class="flex flex-wrap gap-2">
              <button type="button" onclick="addItemRow()" class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-900 border border-sky-200 transition">+ Thêm mục</button>
              <button type="button" onclick="openPasteModal()" class="px-3 py-1.5 text-xs font-semibold rounded-lg bg-white hover:bg-sky-50 text-sky-800 border border-sky-200 transition">Dán từ Excel</button>
              <button id="btn-save-config" type="button" onclick="saveConfig()" class="px-4 py-1.5 text-xs font-bold rounded-lg bg-sky-500 hover:bg-sky-600 disabled:opacity-60 text-white shadow-sm transition">Lưu &amp; Cập nhật ngay</button>
            </div>
          </div>

          <div class="text-xs text-sky-800 bg-sky-50 border border-sky-200 rounded-xl px-3.5 py-2.5">
            Khi nhấn <strong>Lưu &amp; Cập nhật ngay</strong>, tên bộ công cụ ở header và danh sách mục sẽ tự động đồng bộ tức thì sang trang Hội đồng chuyên gia (giữ nguyên điểm đã chấm của các mục không bị xóa).
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="bg-sky-100 text-sky-950 border-b border-sky-200">
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-16 border-r border-sky-200">STT</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-[41%] border-r border-sky-200">TIẾNG ANH</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-[41%] border-r border-sky-200">TIẾNG VIỆT</th>
                  <th class="px-3 py-3 text-center text-xs font-bold uppercase w-32">Thao tác</th>
                </tr>
              </thead>
              <tbody id="config-items-tbody" class="divide-y divide-sky-100"></tbody>
            </table>
          </div>
        </div>
      </section>

      <!-- TAB 4: XUẤT BÁO CÁO EXCEL -->
      <section id="tab-export" class="hidden">
        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden max-w-3xl">
          <div class="bg-sky-100 text-sky-950 border-b border-sky-200 px-5 py-3.5">
            <h2 class="text-sm font-bold">Xuất báo cáo Excel tổng hợp</h2>
          </div>
          <div class="p-5 space-y-4">
            <p class="text-sm text-slate-600 leading-relaxed">
              Mặc định xuất toàn bộ dữ liệu từ bản đánh giá mới nhất của từng chuyên gia vào 5 trang tính:
              <strong class="text-sky-950">ThongTin_HoiDong</strong>,
              <strong class="text-sky-950">TongHop_CVI</strong> (Điểm TB, SD, I-CVI, S-CVI/Ave, S-CVI/UA),
              <strong class="text-sky-950">MaTran_Diem</strong>,
              <strong class="text-sky-950">ChiTiet_GopY</strong> và
              <strong class="text-sky-950">LichSu_Gui</strong>.
            </p>
            <div>
              <button type="button" onclick="exportFullExcel()" class="px-5 py-2.5 text-sm font-bold rounded-xl bg-sky-500 hover:bg-sky-600 text-white shadow-sm transition">
                Xuất báo cáo Excel
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;
  document.getElementById("chk-latest-only").addEventListener("change", renderExpertsAndHistory);
  workspaceRendered = true;
}

window.switchTab = (tab) => {
  activeTab = tab;
  document.querySelectorAll(".tab-btn").forEach(b => {
    const active = b.dataset.tab === tab;
    b.className = active
      ? "tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-bold rounded-xl bg-sky-500 text-white transition"
      : "tab-btn px-3.5 py-1.5 text-xs sm:text-sm font-semibold rounded-xl text-sky-800 hover:bg-sky-50 transition";
  });
  ["overview", "experts", "items", "export"].forEach(id => {
    document.getElementById(`tab-${id}`)?.classList.toggle("hidden", id !== tab);
  });
};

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
    const ua = n > 0 && agree === n;
    return { item: it, stt: idx + 1, n, agree, mean, sd, icvi, ua };
  });
}

function renderOverview() {
  if (!workspaceRendered) return;
  const items = configData.items || [];
  const latestSubs = getLatestSubmissionsByExpert();
  const draftOnlyCount = draftsList.filter(d => d.status !== "submitted" && !latestSubs.some(s => s.uid === d.uid)).length;

  document.getElementById("kpi-experts").textContent = `${latestSubs.length} / ${draftOnlyCount}`;
  document.getElementById("kpi-item-count").textContent = String(items.length);

  const rows = computeStatsForItems(items, latestSubs);
  const validMeans = rows.map(r => r.mean).filter(v => v !== null);
  const validICVI = rows.map(r => r.icvi).filter(v => v !== null);
  const overallMean = validMeans.length ? (validMeans.reduce((a, b) => a + b, 0) / validMeans.length) : null;
  const scviAve = validICVI.length ? (validICVI.reduce((a, b) => a + b, 0) / validICVI.length) : null;
  const scviUA = items.length && validICVI.length ? (rows.filter(r => r.ua).length / items.length) : null;

  document.getElementById("kpi-mean").textContent = overallMean !== null ? overallMean.toFixed(2) : "—";
  document.getElementById("kpi-scvi").textContent = scviAve !== null
    ? `${scviAve.toFixed(2)} / ${scviUA.toFixed(2)}`
    : "—";

  document.getElementById("scvi-breakdown").innerHTML = `
    <span><strong class="text-sky-800">Số mục:</strong> ${items.length}</span>
    <span><strong class="text-sky-800">Điểm TB chung:</strong> ${overallMean !== null ? overallMean.toFixed(2) : "—"}</span>
    <span><strong class="text-sky-800">S-CVI/Ave:</strong> ${scviAve !== null ? scviAve.toFixed(2) : "—"}</span>
    <span><strong class="text-sky-800">S-CVI/UA:</strong> ${scviUA !== null ? scviUA.toFixed(2) : "—"}</span>
  `;

  const tbody = document.getElementById("cvi-tbody");
  if (!items.length) {
    tbody.innerHTML = `<tr><td colspan="8" class="px-4 py-8 text-center text-sm text-slate-500">Chưa có bộ mục. Chuyển sang tab "Chỉnh sửa bộ công cụ &amp; mục" để thêm mục.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows.map(r => `
    <tr class="hover:bg-sky-50/40 transition-colors">
      <td class="px-3 py-3 text-center align-middle font-bold text-sky-950 border-r border-sky-100">${r.stt}</td>
      <td class="px-3 py-3 align-middle text-slate-700 whitespace-pre-wrap border-r border-sky-100">${escapeHtml(r.item.en)}</td>
      <td class="px-3 py-3 align-middle font-medium text-sky-950 whitespace-pre-wrap border-r border-sky-100">${escapeHtml(r.item.vi)}</td>
      <td class="px-3 py-3 text-center align-middle font-medium text-slate-700 border-r border-sky-100">${r.n}</td>
      <td class="px-3 py-3 text-center align-middle border-r border-sky-100">
        <div class="font-bold text-sky-950">${r.mean !== null ? r.mean.toFixed(2) : "—"}</div>
        ${r.sd !== null ? `<div class="text-[11px] text-slate-500">± ${r.sd.toFixed(2)}</div>` : ""}
      </td>
      <td class="px-3 py-3 text-center align-middle font-medium text-slate-700 border-r border-sky-100">${r.n > 0 ? `${r.agree}/${r.n}` : "—"}</td>
      <td class="px-3 py-3 text-center align-middle font-bold text-sky-950 border-r border-sky-100">${r.icvi !== null ? r.icvi.toFixed(2) : "—"}</td>
      <td class="px-3 py-3 text-center align-middle">
        <button type="button" class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition btn-item-detail" data-item-id="${escapeHtml(r.item.id)}">Xem</button>
      </td>
    </tr>
  `).join("");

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
    const name = sub.profile?.displayName || formatDisplayName(sub.profile) || "—";
    const email = sub.email || "";
    const spec = getProfileSpecialty(sub.profile);
    const org = getProfileOrg(sub.profile);
    const extra = [spec, org].filter(Boolean).join(" — ");
    const color = val === 1 ? "text-rose-600" : val === 2 ? "text-amber-600" : val === 3 ? "text-sky-600" : val === 4 ? "text-emerald-600" : "text-slate-400";
    return `
      <tr>
        <td class="px-3 py-2.5 align-middle border-r border-sky-100">
          <div class="font-bold text-sky-950">${escapeHtml(name)}</div>
          <div class="text-xs font-mono text-sky-700">${escapeHtml(email)}</div>
          ${extra ? `<div class="text-xs text-slate-500 mt-0.5">${escapeHtml(extra)}</div>` : ""}
        </td>
        <td class="px-3 py-2.5 text-center align-middle font-bold ${color} border-r border-sky-100">${val ? `${val} - ${getLevelLabel(val)}` : "—"}</td>
        <td class="px-3 py-2.5 align-middle text-slate-700 whitespace-pre-wrap">${escapeHtml(note)}</td>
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
        <table class="w-full border-collapse text-sm">
          <thead>
            <tr class="bg-sky-100 text-sky-950 border-b border-sky-200">
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase w-[32%] border-r border-sky-200">Chuyên gia</th>
              <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-44 border-r border-sky-200">Mức độ phù hợp</th>
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase">Góp ý chỉnh sửa</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-sky-100">
            ${rowsHtml || `<tr><td colspan="3" class="px-4 py-6 text-center text-sm text-slate-500">Chưa có chuyên gia nào gửi bản đánh giá.</td></tr>`}
          </tbody>
        </table>
      </div>
    </div>
  `;
  openModal("item-detail-modal");
}

function renderExpertsAndHistory() {
  if (!workspaceRendered) return;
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
    `Tổng tài khoản: ${roster.length} • Đã gửi: ${latestSubs.length} • Tổng bản đánh giá đã gửi: ${historyList.length}`;

  document.getElementById("roster-tbody").innerHTML = roster.map((entry, i) => {
    const name = entry.profile?.displayName || formatDisplayName(entry.profile) || "—";
    const email = entry.email || entry.profile?.email || "";
    const spec = getProfileSpecialty(entry.profile) || "—";
    const org = getProfileOrg(entry.profile) || "—";
    let status = `<span class="text-xs font-medium text-slate-500">Chưa bắt đầu</span>`;
    if (entry.latestSub && entry.draft?.status === "draft") {
      status = `<span class="px-2 py-0.5 text-xs font-semibold rounded-lg bg-sky-100 text-sky-800 border border-sky-200">Đang sửa bản đánh giá mới</span>`;
    } else if (entry.latestSub) {
      status = `<span class="px-2 py-0.5 text-xs font-bold rounded-lg bg-emerald-100 text-emerald-800 border border-emerald-200">Đã gửi</span>`;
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
        <td class="px-3 py-3 text-center align-middle font-bold text-sky-950 border-r border-sky-100">${i + 1}</td>
        <td class="px-3 py-3 align-middle border-r border-sky-100">
          <div class="font-semibold text-sky-950">${escapeHtml(name)}</div>
          <div class="text-xs font-mono text-sky-700">${escapeHtml(email)}</div>
        </td>
        <td class="px-3 py-3 align-middle text-slate-700 border-r border-sky-100">${escapeHtml(spec)}</td>
        <td class="px-3 py-3 align-middle text-slate-700 border-r border-sky-100">${escapeHtml(org)}</td>
        <td class="px-3 py-3 text-center align-middle border-r border-sky-100">${status}</td>
        <td class="px-3 py-3 text-center align-middle font-semibold text-sky-950 border-r border-sky-100">${doneItems}/${itemsCount}</td>
        <td class="px-3 py-3 text-center align-middle text-xs font-mono text-slate-600">${escapeHtml(formatDateTimeVN(lastTime))}</td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="7" class="px-4 py-6 text-center text-sm text-slate-500">Chưa có chuyên gia nào đăng nhập.</td></tr>`;

  const listToShow = document.getElementById("chk-latest-only").checked ? latestSubs : historyList;
  document.getElementById("history-tbody").innerHTML = listToShow.map((sub, i) => {
    const name = sub.profile?.displayName || formatDisplayName(sub.profile) || "—";
    const email = sub.email || "";
    const snapItems = sub.itemsSnapshot || items;
    const scores = snapItems.map(it => getScoreValue(sub.ratings, it.id)).filter(v => v >= 1 && v <= 4);
    const meanTxt = scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2) : "—";
    return `
      <tr class="hover:bg-sky-50/40 transition-colors">
        <td class="px-3 py-3 text-center align-middle font-bold text-sky-950 border-r border-sky-100">${i + 1}</td>
        <td class="px-3 py-3 align-middle border-r border-sky-100">
          <div class="font-semibold text-sky-950">${escapeHtml(name)}</div>
          <div class="text-xs font-mono text-sky-700">${escapeHtml(email)}</div>
        </td>
        <td class="px-3 py-3 text-center align-middle font-medium text-sky-950 border-r border-sky-100">${sub.itemCount ?? snapItems.length}</td>
        <td class="px-3 py-3 text-center align-middle font-bold text-sky-950 border-r border-sky-100">${meanTxt}</td>
        <td class="px-3 py-3 text-center align-middle text-xs font-mono text-slate-600 border-r border-sky-100">${escapeHtml(formatDateTimeVN(sub.submittedAt))}</td>
        <td class="px-3 py-3 text-center align-middle">
          <button type="button" class="px-2.5 py-1 text-xs font-semibold rounded-lg bg-white hover:bg-sky-100 text-sky-800 border border-sky-200 transition btn-view-sub" data-sub-id="${escapeHtml(sub.id)}">Xem</button>
        </td>
      </tr>
    `;
  }).join("") || `<tr><td colspan="6" class="px-4 py-6 text-center text-sm text-slate-500">Chưa có bản đánh giá nào được gửi.</td></tr>`;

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
  document.getElementById("submitted-preview-modal-title").textContent = `Bản đánh giá: ${name}`;
  const items = sub.itemsSnapshot || configData.items || [];

  document.getElementById("submitted-preview-modal-body").innerHTML = `
    <div class="bg-white rounded-2xl border border-sky-200 p-4 mb-4 text-sm space-y-1 shadow-sm">
      <div><strong class="text-sky-800">Email:</strong> <span class="font-mono text-xs">${escapeHtml(sub.email || "")}</span>${spec ? ` • <strong class="text-sky-800">Chuyên ngành:</strong> ${escapeHtml(spec)}` : ""}${org ? ` • <strong class="text-sky-800">Đơn vị:</strong> ${escapeHtml(org)}` : ""}</div>
      <div><strong class="text-sky-800">Thời gian gửi:</strong> ${escapeHtml(formatDateTimeVN(sub.submittedAt))}</div>
    </div>
    <div class="bg-white rounded-2xl border border-sky-200 overflow-hidden shadow-sm">
      <div class="overflow-x-auto">
        <table class="w-full border-collapse text-sm">
          <thead>
            <tr class="bg-sky-100 text-sky-950 border-b border-sky-200">
              <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-14 border-r border-sky-200">STT</th>
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-200">TIẾNG ANH</th>
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase border-r border-sky-200">TIẾNG VIỆT</th>
              <th class="px-3 py-2.5 text-center text-xs font-bold uppercase w-44 border-r border-sky-200">MỨC ĐỘ PHÙ HỢP</th>
              <th class="px-3 py-2.5 text-left text-xs font-bold uppercase">GÓP Ý CHỈNH SỬA</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-sky-100">
            ${items.map((it, idx) => {
              const val = getScoreValue(sub.ratings, it.id);
              const note = val <= 3 ? (sub.notes?.[it.id] || "") : "";
              return `
                <tr>
                  <td class="px-3 py-2.5 text-center font-bold text-sky-950 border-r border-sky-100">${it.stt || idx + 1}</td>
                  <td class="px-3 py-2.5 text-slate-700 whitespace-pre-wrap border-r border-sky-100">${escapeHtml(it.en)}</td>
                  <td class="px-3 py-2.5 font-medium text-sky-950 whitespace-pre-wrap border-r border-sky-100">${escapeHtml(it.vi)}</td>
                  <td class="px-3 py-2.5 text-center font-bold text-sky-950 border-r border-sky-100">${val ? `${val} - ${getLevelLabel(val)}` : "—"}</td>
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
}

function renderConfigEditor() {
  if (!workspaceRendered) return;
  document.getElementById("cfg-title").value = configData.title || "";
  document.getElementById("cfg-is-open").checked = configData.isOpen !== false;

  const tbody = document.getElementById("config-items-tbody");
  if (!editableItems.length) {
    tbody.innerHTML = `<tr><td colspan="4" class="px-4 py-8 text-center text-sm text-slate-500">Chưa có mục nào. Dùng "+ Thêm mục" hoặc "Dán từ Excel".</td></tr>`;
    return;
  }

  tbody.innerHTML = editableItems.map((it, idx) => `
    <tr class="hover:bg-sky-50/40 transition-colors">
      <td class="px-3 py-3 text-center align-middle font-bold text-sky-950 border-r border-sky-100">${idx + 1}</td>
      <td class="px-3 py-3 align-middle border-r border-sky-100">
        <textarea class="edit-en w-full px-3 py-2 text-sm rounded-xl border border-sky-200 resize-none overflow-hidden focus:ring-2 focus:ring-sky-400 focus:border-sky-400 outline-none bg-white text-sky-950" data-idx="${idx}">${escapeHtml(it.en)}</textarea>
      </td>
      <td class="px-3 py-3 align-middle border-r border-sky-100">
        <textarea class="edit-vi w-full px-3 py-2 text-sm rounded-xl border border-sky-200 resize-none overflow-hidden focus:ring-2 focus:ring-sky-400 focus:border-sky-400 outline-none bg-white text-sky-950" data-idx="${idx}">${escapeHtml(it.vi)}</textarea>
      </td>
      <td class="px-3 py-3 text-center align-middle">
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
      const idx = Number(btn.dataset.idx);
      const item = editableItems[idx];
      const preview = String(item?.vi || item?.en || "").trim().slice(0, 90);
      showConfirm({
        title: `Xác nhận xóa mục ${idx + 1}`,
        message: `Bạn có chắc muốn xóa mục ${idx + 1}${preview ? ` ("${preview}${preview.length >= 90 ? "..." : ""}")` : ""} khỏi danh sách không?\nLưu ý: Cần nhấn "Lưu & Cập nhật ngay" sau khi chỉnh sửa để áp dụng lên hệ thống.`,
        okText: "Xóa mục",
        danger: true,
        onConfirm: async () => {
          editableItems.splice(idx, 1);
          renderConfigEditor();
          showToast(`Đã xóa mục ${idx + 1} khỏi bảng chỉnh sửa.`, "info");
        }
      });
    });
  });
}

function buildCVISheetRows(items, latestSubs) {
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
      "TIẾNG ANH": `S-CVI/Ave: ${scviAve.toFixed(3)}`,
      "TIẾNG VIỆT": `S-CVI/UA: ${scviUA.toFixed(3)}`,
      "SỐ CHUYÊN GIA": latestSubs.length,
      "ĐIỂM TB": Number(overallMean.toFixed(2)),
      "ĐỘ LỆCH CHUẨN (SD)": "",
      "SỐ CHỌN 3-4": "",
      "I-CVI": Number(scviAve.toFixed(3)),
      "TỔNG HỢP GÓP Ý": ""
    });
  }
  return rows;
}

async function initCoordinatorDataAndListeners() {
  if (!isCoordinatorEmail(currentUser?.email)) return;
  clearSubscriptions();

  const cfgSnap = await withTimeout(getDoc(doc(db, "beaton_meta", "expert_config")), 8000);
  if (cfgSnap.exists()) {
    configData = { ...configData, ...cfgSnap.data() };
    if (!Array.isArray(configData.items)) configData.items = [];
  }
  editableItems = JSON.parse(JSON.stringify(configData.items || []));
  applyToolNameToUI(configData.title);
  renderConfigEditor();

  activeUnsubs.push(
    onSnapshot(collection(db, "beaton_users"), (snap) => {
      usersMap = new Map();
      snap.forEach(d => usersMap.set(d.id, d.data()));
      renderExpertsAndHistory();
    }, (err) => console.error("users snapshot:", err)),

    onSnapshot(collection(db, "beaton_expert_drafts"), (snap) => {
      draftsList = [];
      snap.forEach(d => draftsList.push({ id: d.id, ...d.data() }));
      renderOverview();
      renderExpertsAndHistory();
    }, (err) => console.error("drafts snapshot:", err)),

    onSnapshot(collection(db, "beaton_expert_history"), (snap) => {
      historyList = [];
      snap.forEach(d => historyList.push({ id: d.id, ...d.data() }));
      historyList.sort((a, b) => tsToMs(b.submittedAt) - tsToMs(a.submittedAt));
      renderOverview();
      renderExpertsAndHistory();
    }, (err) => console.error("history snapshot:", err))
  );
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
  clearSubscriptions();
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
    await initCoordinatorDataAndListeners();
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

window.handleProfileEditSubmit = (e) => {
  e.preventDefault();
  const errBox = document.getElementById("edit-profile-error");
  errBox.classList.add("hidden");
  const fullName = document.getElementById("edit-profile-name").value.trim();
  if (!fullName) {
    errBox.textContent = "Vui lòng nhập Họ và tên.";
    errBox.classList.remove("hidden");
    return;
  }
  const degree = document.getElementById("edit-profile-degree").value.trim();
  const specialty = document.getElementById("edit-profile-specialty").value.trim();
  const org = document.getElementById("edit-profile-org").value.trim();

  showConfirm({
    title: "Xác nhận lưu thông tin cá nhân",
    message: "Bạn có chắc muốn lưu các thay đổi thông tin cá nhân này không?",
    okText: "Lưu thông tin",
    onConfirm: async () => {
      await saveProfileDoc({ fullName, degree, specialty, org });
      closeModal("profile-edit-modal");
      showToast("Đã cập nhật thông tin cá nhân.", "success");
    }
  });
};

window.addItemRow = () => {
  editableItems.push({ id: genId(), en: "", vi: "" });
  renderConfigEditor();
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
  const replaceAll = document.getElementById("chk-paste-replace").checked;
  const applyNow = () => {
    editableItems = replaceAll ? parsed : editableItems.concat(parsed);
    renderConfigEditor();
    closeModal("paste-modal");
    showToast(`Đã nạp ${parsed.length} mục. Nhấn "Lưu & Cập nhật ngay" để đồng bộ sang trang Chuyên gia.`, "success");
  };

  if (replaceAll && editableItems.length > 0) {
    showConfirm({
      title: "Xác nhận thay thế danh sách mục",
      message: `Thao tác này sẽ xóa toàn bộ ${editableItems.length} mục hiện tại trong bảng chỉnh sửa và thay bằng ${parsed.length} mục vừa dán. Bạn có chắc muốn tiếp tục?`,
      okText: "Thay thế",
      danger: true,
      onConfirm: async () => applyNow()
    });
  } else {
    applyNow();
  }
};

window.saveConfig = () => {
  if (!isCoordinatorEmail(currentUser?.email)) {
    showToast("Tài khoản không có quyền điều phối.", "error");
    return;
  }
  const title = document.getElementById("cfg-title").value.trim() || DEFAULT_TOOL_NAME;
  const isOpen = document.getElementById("cfg-is-open").checked;
  const cleanItems = editableItems
    .filter(it => String(it.en || "").trim() || String(it.vi || "").trim())
    .map(it => ({ id: it.id || genId(), en: String(it.en || "").trim(), vi: String(it.vi || "").trim() }));

  showConfirm({
    title: "Xác nhận lưu & cập nhật bộ công cụ",
    message: `Tên bộ công cụ: ${title}\nSố mục: ${cleanItems.length}\nTrạng thái: ${isOpen ? "Đang mở chấm điểm" : "Đang tạm khóa"}\n\nThay đổi sẽ được đồng bộ ngay sang trang Hội đồng chuyên gia. Bạn có chắc muốn lưu?`,
    okText: "Lưu & Cập nhật",
    onConfirm: async () => {
      const btn = document.getElementById("btn-save-config");
      btn.disabled = true;
      try {
        const payload = {
          title,
          isOpen,
          configVersion: (configData.configVersion || 0) + 1,
          items: cleanItems,
          updatedAt: serverTimestamp(),
          updatedBy: currentUser.email
        };
        await setDoc(doc(db, "beaton_meta", "expert_config"), payload);
        configData = payload;
        editableItems = JSON.parse(JSON.stringify(cleanItems));
        applyToolNameToUI(configData.title);
        renderConfigEditor();
        renderOverview();
        renderExpertsAndHistory();
        showToast("Đã lưu và đồng bộ ngay sang trang Hội đồng chuyên gia.", "success");
      } finally {
        btn.disabled = false;
      }
    }
  });
};

window.exportFullExcel = () => {
  const items = configData.items || [];
  const latestSubs = getLatestSubmissionsByExpert();

  const s1Rows = latestSubs.map((sub, i) => ({
    "STT": i + 1,
    "HỌ TÊN": sub.profile?.displayName || formatDisplayName(sub.profile) || "",
    "EMAIL": sub.email || "",
    "CHUYÊN NGÀNH": getProfileSpecialty(sub.profile),
    "ĐƠN VỊ CÔNG TÁC": getProfileOrg(sub.profile),
    "SỐ MỤC": sub.itemCount ?? items.length,
    "THỜI GIAN GỬI": formatDateTimeVN(sub.submittedAt)
  }));

  const s2Rows = buildCVISheetRows(items, latestSubs);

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
    "MÃ BẢN ĐÁNH GIÁ": sub.id,
    "CHUYÊN GIA": sub.profile?.displayName || formatDisplayName(sub.profile) || sub.email,
    "EMAIL": sub.email || "",
    "SỐ MỤC": sub.itemCount ?? (sub.itemsSnapshot?.length || 0),
    "THỜI GIAN GỬI": formatDateTimeVN(sub.submittedAt)
  }));

  const wb = XLSX.utils.book_new();
  const ws1 = XLSX.utils.json_to_sheet(s1Rows.length ? s1Rows : [{ "STT": "" }]);
  ws1["!cols"] = [{ wch: 6 }, { wch: 28 }, { wch: 28 }, { wch: 24 }, { wch: 30 }, { wch: 10 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, ws1, "ThongTin_HoiDong");

  const ws2 = XLSX.utils.json_to_sheet(s2Rows.length ? s2Rows : [{ "STT": "" }]);
  ws2["!cols"] = [
    { wch: 10 }, { wch: 40 }, { wch: 40 },
    { wch: 14 }, { wch: 11 }, { wch: 16 }, { wch: 13 }, { wch: 11 }, { wch: 48 }
  ];
  XLSX.utils.book_append_sheet(wb, ws2, "TongHop_CVI");

  const ws3 = XLSX.utils.json_to_sheet(s3Rows.length ? s3Rows : [{ "STT": "" }]);
  ws3["!cols"] = [{ wch: 6 }, { wch: 36 }, { wch: 36 }, ...Array(latestSubs.length).fill({ wch: 20 })];
  XLSX.utils.book_append_sheet(wb, ws3, "MaTran_Diem");

  const ws4 = XLSX.utils.json_to_sheet(s4Rows.length ? s4Rows : [{ "STT MỤC": "" }]);
  ws4["!cols"] = [{ wch: 8 }, { wch: 26 }, { wch: 26 }, { wch: 36 }, { wch: 36 }, { wch: 12 }, { wch: 18 }, { wch: 42 }];
  XLSX.utils.book_append_sheet(wb, ws4, "ChiTiet_GopY");

  const ws5 = XLSX.utils.json_to_sheet(s5Rows.length ? s5Rows : [{ "STT": "" }]);
  ws5["!cols"] = [{ wch: 6 }, { wch: 24 }, { wch: 28 }, { wch: 26 }, { wch: 10 }, { wch: 22 }];
  XLSX.utils.book_append_sheet(wb, ws5, "LichSu_Gui");

  XLSX.writeFile(wb, `BaoCao_HoiDongChuyenGia_${todayISO()}.xlsx`);
};

let authResolved = false;
setTimeout(() => {
  if (!authResolved) showScreen("login-screen");
}, 4000);

onAuthStateChanged(auth, async (user) => {
  authResolved = true;
  currentUser = user;
  clearSubscriptions();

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

    updateUserHeader(formatDisplayName(userProfile), user.email);
    ensureWorkspaceShell();
    showScreen("workspace-wrapper");
    await initCoordinatorDataAndListeners();
  } catch (err) {
    console.error(err);
    updateUserHeader(user.displayName, user.email);
    ensureWorkspaceShell();
    showScreen("workspace-wrapper");
    showToast("Không thể tải đầy đủ dữ liệu từ Firestore. Kiểm tra firestore.rules và kết nối mạng.", "error");
  }
});
