// ============================================================================
// Trang Hội đồng chuyên gia độc lập — Đánh giá bản dịch Back-PAQ-10 (expert.js)
// - Đánh giá thang 1–4 điểm cho cả Phần Dịch xuôi và Phần Dịch ngược
// - 5 cột chuẩn: STT | TIẾNG ANH | TIẾNG VIỆT | MỨC ĐỘ PHÙ HỢP | GÓP Ý CHỈNH SỬA
// - Điểm 1–3 bắt buộc điền góp ý chỉnh sửa; điểm 4 không cần góp ý
// - Tự động lưu bản nháp lên Firestore, xem lịch sử đánh giá đã gửi & xuất Excel
// - Hoạt động hoàn toàn độc lập (không cần dùng chung common.js)
// ============================================================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot,
  collection,
  getDocs,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

// ============================================================================
// 1. CẤU HÌNH FIREBASE, DANH SÁCH MỤC BACK-PAQ-10 & THANG ĐIỂM ĐÁNH GIÁ 1–4
// ============================================================================
const MANUAL_FIREBASE_CONFIG = {
  apiKey: "AIzaSyDTcb9gUB0bNRe9EKXhk0pTdc_gLlJe4l8",
  authDomain: "chuyen-ngu-back-paq.firebaseapp.com",
  projectId: "chuyen-ngu-back-paq",
  storageBucket: "chuyen-ngu-back-paq.firebasestorage.app",
  messagingSenderId: "265825247311",
  appId: "1:265825247311:web:a4c1c38e2bec1ba82e0a3a",
  measurementId: "G-FYMM0VVRYS"
};

const appId = typeof __app_id !== 'undefined' ? __app_id : 'chuyen-ngu-back-paq';
const firebaseConfig =
  typeof __firebase_config !== 'undefined'
    ? JSON.parse(__firebase_config)
    : MANUAL_FIREBASE_CONFIG;

const ALLOWED_COORDINATOR_EMAILS = [
  'hoangtran1483@gmail.com',
  'nghiencuukhoahoc.ltv@gmail.com'
];

// Bảng hướng dẫn chấm điểm 1–4 theo đúng chuẩn yêu cầu
const SCORE_RUBRIC = [
  {
    score: 1,
    level: 'Không phù hợp',
    meaning: 'Bản dịch sai nghĩa hoặc làm mất hoàn toàn nội dung của bản gốc; phải dịch lại.',
    requiresComment: true,
    activeClass: 'bg-rose-600 text-white border-rose-700 ring-2 ring-rose-200 shadow-sm',
    idleClass: 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50',
    badgeClass: 'bg-rose-50 text-rose-700 border-rose-200'
  },
  {
    score: 2,
    level: 'Ít phù hợp',
    meaning: 'Truyền tải được một phần ý nghĩa nhưng còn sai lệch/mơ hồ; cần chỉnh sửa đáng kể.',
    requiresComment: true,
    activeClass: 'bg-amber-500 text-white border-amber-600 ring-2 ring-amber-200 shadow-sm',
    idleClass: 'bg-white text-amber-800 border-amber-200 hover:bg-amber-50',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200'
  },
  {
    score: 3,
    level: 'Phù hợp',
    meaning: 'Truyền tải đúng ý nghĩa, chỉ cần chỉnh sửa nhỏ về từ ngữ hoặc cách diễn đạt.',
    requiresComment: true,
    activeClass: 'bg-sky-600 text-white border-sky-700 ring-2 ring-sky-200 shadow-sm',
    idleClass: 'bg-white text-sky-800 border-sky-200 hover:bg-sky-50',
    badgeClass: 'bg-sky-50 text-sky-800 border-sky-200'
  },
  {
    score: 4,
    level: 'Rất phù hợp',
    meaning: 'Tương đương hoàn toàn với bản gốc về ngữ nghĩa, ngữ dụng và văn hoá; không cần chỉnh sửa.',
    requiresComment: false,
    activeClass: 'bg-emerald-600 text-white border-emerald-700 ring-2 ring-emerald-200 shadow-sm',
    idleClass: 'bg-white text-emerald-800 border-emerald-200 hover:bg-emerald-50',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200'
  }
];

const DEFAULT_SOURCE_ITEMS = [
  { id: 'TITLE', group: 'A', groupLabel: 'Tiêu đề & Hướng dẫn', source: 'Back pain attitudes questionnaire - 10 item' },
  { id: 'INST_1', group: 'A', groupLabel: 'Tiêu đề & Hướng dẫn', source: 'Please answer all questions' },
  { id: 'INST_2', group: 'A', groupLabel: 'Tiêu đề & Hướng dẫn', source: 'Mark your answers like this ☑' },
  { id: 'INST_3', group: 'A', groupLabel: 'Tiêu đề & Hướng dẫn', source: 'If you make a mistake, do this ☒ then tick the correct response ☑' },
  { id: 'SCALE_PROMPT', group: 'A', groupLabel: 'Tiêu đề & Hướng dẫn', source: 'Please rate each statement as:' },
  { id: 'SCALE_1', group: 'B', groupLabel: 'Thang đo 5 mức độ', source: 'False' },
  { id: 'SCALE_2', group: 'B', groupLabel: 'Thang đo 5 mức độ', source: 'Possibly false' },
  { id: 'SCALE_3', group: 'B', groupLabel: 'Thang đo 5 mức độ', source: 'Unsure' },
  { id: 'SCALE_4', group: 'B', groupLabel: 'Thang đo 5 mức độ', source: 'Possibly true' },
  { id: 'SCALE_5', group: 'B', groupLabel: 'Thang đo 5 mức độ', source: 'True' },
  { id: 'SEC_1', group: 'C', groupLabel: 'Các phần & 10 mục', source: 'These questions are about your own back' },
  { id: 'ITEM_1', group: 'C', groupLabel: 'Các phần & 10 mục', source: '1. It is easy to injure your back' },
  { id: 'ITEM_2', group: 'C', groupLabel: 'Các phần & 10 mục', source: '2. You could injure your back if you are not careful' },
  { id: 'SEC_2', group: 'C', groupLabel: 'Các phần & 10 mục', source: 'These questions are about back pain in general' },
  { id: 'ITEM_3', group: 'C', groupLabel: 'Các phần & 10 mục', source: '3. Back pain means that you have injured your back' },
  { id: 'ITEM_4', group: 'C', groupLabel: 'Các phần & 10 mục', source: '4. A twinge in your back can be the first sign of a serious injury' },
  { id: 'SEC_3', group: 'C', groupLabel: 'Các phần & 10 mục', source: 'These questions are about what you should do if you have back pain' },
  { id: 'ITEM_5', group: 'C', groupLabel: 'Các phần & 10 mục', source: '5. If you have back pain you should avoid exercise' },
  { id: 'ITEM_6', group: 'C', groupLabel: 'Các phần & 10 mục', source: '6. If you have back pain you should try to stay active' },
  { id: 'SEC_4', group: 'C', groupLabel: 'Các phần & 10 mục', source: 'These questions are about recovering from back pain' },
  { id: 'ITEM_7', group: 'C', groupLabel: 'Các phần & 10 mục', source: '7. Focussing on things other than your back helps you to recover from back pain' },
  { id: 'ITEM_8', group: 'C', groupLabel: 'Các phần & 10 mục', source: '8. Expecting your back pain to get better helps you to recover from back pain' },
  { id: 'ITEM_9', group: 'C', groupLabel: 'Các phần & 10 mục', source: '9. Once you have had back pain there is always a weakness' },
  { id: 'ITEM_10', group: 'C', groupLabel: 'Các phần & 10 mục', source: '10. There is a high chance that an episode of back pain will not resolve' }
];

// ============================================================================
// 2. BIẾN KẾT NỐI FIRESTORE & TRẠNG THÁI ỨNG DỤNG
// ============================================================================
let app = null;
let auth = null;
let db = null;
let fbUser = null;
let isCloudConnected = false;
let activeUnsubscribers = [];
let pendingProfileUser = null;
let autoSaveTimer = null;
let isAutoSaving = false;
let hasQueuedAutoSave = false;
let sheetJsPromise = null;

function createEmptyItemsMap() {
  const map = {};
  DEFAULT_SOURCE_ITEMS.forEach((item, idx) => {
    map[item.id] = {
      id: item.id,
      order: idx,
      group: item.group,
      groupLabel: item.groupLabel,
      source: item.source,
      t1: '',
      t2: '',
      t12: '',
      bt1: '',
      bt2: '',
      preFinal: ''
    };
  });
  return map;
}

const state = {
  currentUser: null,
  activeSection: 'forward', // 'forward' (Phần Dịch xuôi) | 'back' (Phần Dịch ngược)
  filterMode: 'ALL',        // 'ALL' | 'UNFINISHED' | 'NEEDS_COMMENT'
  guideOpen: true,
  selectedForwardSourceKey: 'AUTO',
  selectedBackSourceKey: 'AUTO',
  items: createEmptyItemsMap(),
  legacySubmissions: {},    // Từ beaton_meta/submissions (nếu có dữ liệu cũ)
  forwardTranslationHistory: [], // Các bản dịch xuôi đã gửi trong beaton_submission_history
  backTranslationHistory: [],    // Các bản dịch ngược đã gửi trong beaton_submission_history
  mySavedEval: {
    forward: {},            // { [itemId]: { score: 1..4, comment: '', updatedAt: '' } }
    back: {}
  },
  localEvalDrafts: {
    forward: {},
    back: {}
  },
  mySubmittedEvaluations: [] // Lịch sử các lần gửi đánh giá của chính chuyên gia
};

function isCloudReady() {
  return Boolean(isCloudConnected && db && fbUser);
}

function getAccountsCol() {
  return collection(db, 'artifacts', appId, 'public', 'data', 'beaton_accounts');
}
function getAccountDoc(id) {
  return doc(db, 'artifacts', appId, 'public', 'data', 'beaton_accounts', id);
}
function getItemsCol() {
  return collection(db, 'artifacts', appId, 'public', 'data', 'beaton_items');
}
function getLegacySubmissionsDoc() {
  return doc(db, 'artifacts', appId, 'public', 'data', 'beaton_meta', 'submissions');
}
function getExpertDraftDoc(expertKey) {
  return doc(db, 'artifacts', appId, 'public', 'data', 'beaton_expert_drafts', expertKey);
}
function getSubmissionHistoryCol() {
  return collection(db, 'artifacts', appId, 'public', 'data', 'beaton_submission_history');
}
function getSubmissionHistoryDoc(versionId) {
  return doc(db, 'artifacts', appId, 'public', 'data', 'beaton_submission_history', versionId);
}

// ============================================================================
// 3. TIỆN ÍCH CHUNG
// ============================================================================
function isAllowedCoordinatorEmail(email) {
  return ALLOWED_COORDINATOR_EMAILS.includes(String(email || '').trim().toLowerCase());
}

function getUserEmail(user) {
  if (!user) return '';
  if (user.email) return String(user.email).trim().toLowerCase();
  if (Array.isArray(user.providerData)) {
    const withEmail = user.providerData.find(p => p && p.email);
    if (withEmail) return String(withEmail.email).trim().toLowerCase();
  }
  return '';
}

function getMyExpertKey() {
  if (state.currentUser && state.currentUser.id) return state.currentUser.id;
  if (fbUser && fbUser.uid) return fbUser.uid;
  return '';
}

function getOrderedItemIds() {
  return Object.values(state.items)
    .filter(i => i.id !== 'ATTRIBUTION')
    .sort((a, b) => (a.order ?? 9999) - (b.order ?? 9999))
    .map(i => i.id);
}

function stripLeadingNumber(text) {
  return String(text || '').replace(/^\s*\d+\.\s*/, '');
}

function toSentenceCase(text) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  return lower.replace(/\p{L}/u, (ch) => ch.toUpperCase());
}

function getDegreeAbbreviation(degree) {
  const raw = String(degree || '').trim();
  if (!raw) return '';
  const match = raw.match(/\(([^)]+)\)/);
  const abbr = (match ? match[1] : raw).trim();
  if (!abbr) return '';
  return abbr.endsWith('.') ? abbr : `${abbr}.`;
}

function formatFullNameWithDegree(name, degree = '') {
  const cleanName = String(name || '').trim();
  if (!cleanName) return '';
  const abbr = getDegreeAbbreviation(degree);
  if (!abbr) return cleanName;
  if (cleanName.toLowerCase().startsWith(abbr.toLowerCase())) return cleanName;
  return `${abbr} ${cleanName}`;
}

function getTimestampMs(val) {
  if (!val) return 0;
  try {
    if (typeof val.toDate === 'function') return val.toDate().getTime();
    if (typeof val === 'object' && typeof val.seconds === 'number') return val.seconds * 1000;
    const d = new Date(val);
    return isNaN(d.getTime()) ? 0 : d.getTime();
  } catch (_) {
    return 0;
  }
}

function formatSavedTime(val) {
  const ms = getTimestampMs(val);
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric'
    });
  } catch (_) {
    return '';
  }
}

function getRubricItem(score) {
  return SCORE_RUBRIC.find(r => r.score === Number(score)) || null;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function escapeAttr(str) {
  return String(str || '').replace(/'/g, "\\'").replace(/"/g, '&quot;');
}

function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const colors = {
    success: 'bg-emerald-600 text-white',
    error: 'bg-rose-600 text-white',
    info: 'bg-sky-700 text-white'
  };
  const toast = document.createElement('div');
  toast.className = `pointer-events-auto px-4 py-2.5 rounded-xl shadow-lg text-sm font-medium transition-all duration-300 max-w-md ${colors[type] || colors.info}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    setTimeout(() => toast.remove(), 300);
  }, 4800);
}

// ============================================================================
// 4. QUẢN LÝ MÀN HÌNH, ĐĂNG NHẬP GOOGLE & THIẾT LẬP HỒ SƠ
// ============================================================================
function hideLoadingScreen() {
  const loader = document.getElementById('loading-screen');
  if (loader) loader.classList.add('hidden');
}

function showLoginScreen(errorMessage = '') {
  hideLoadingScreen();
  pendingProfileUser = null;
  const setupEl = document.getElementById('profile-setup-screen');
  if (setupEl) setupEl.classList.add('hidden');
  const workEl = document.getElementById('workspace-wrapper');
  if (workEl) workEl.classList.add('hidden');
  const loginEl = document.getElementById('login-screen');
  if (loginEl) loginEl.classList.remove('hidden');

  const btn = document.getElementById('google-login-btn');
  const btnText = document.getElementById('google-login-btn-text');
  if (btn) btn.disabled = false;
  if (btnText) btnText.textContent = 'Đăng nhập bằng Google';

  const errBox = document.getElementById('login-error');
  if (errBox) {
    if (errorMessage) {
      errBox.textContent = errorMessage;
      errBox.classList.remove('hidden');
    } else {
      errBox.classList.add('hidden');
    }
  }
}

function showProfileSetupScreen(profileDraft) {
  hideLoadingScreen();
  pendingProfileUser = profileDraft;
  const loginEl = document.getElementById('login-screen');
  if (loginEl) loginEl.classList.add('hidden');
  const workEl = document.getElementById('workspace-wrapper');
  if (workEl) workEl.classList.add('hidden');
  const setupEl = document.getElementById('profile-setup-screen');
  if (setupEl) setupEl.classList.remove('hidden');

  const nameEl = document.getElementById('setup-name');
  if (nameEl) {
    nameEl.value = (profileDraft && profileDraft.name) || '';
    setTimeout(() => nameEl.focus(), 50);
  }
  const degreeEl = document.getElementById('setup-degree');
  if (degreeEl) degreeEl.value = (profileDraft && profileDraft.degree) || '';
  const specEl = document.getElementById('setup-specialty');
  if (specEl) specEl.value = (profileDraft && profileDraft.specialty) || '';
  const orgEl = document.getElementById('setup-org');
  if (orgEl) orgEl.value = (profileDraft && profileDraft.org) || '';
  const emailEl = document.getElementById('setup-email');
  if (emailEl) emailEl.value = (profileDraft && profileDraft.email) || '';

  const errEl = document.getElementById('setup-error');
  if (errEl) errEl.classList.add('hidden');

  const btnEl = document.getElementById('setup-submit-btn');
  if (btnEl) {
    btnEl.disabled = false;
    btnEl.textContent = 'Xác nhận & Bắt đầu đánh giá';
  }
}

function showWorkspace() {
  hideLoadingScreen();
  const loginEl = document.getElementById('login-screen');
  if (loginEl) loginEl.classList.add('hidden');
  const setupEl = document.getElementById('profile-setup-screen');
  if (setupEl) setupEl.classList.add('hidden');
  const workEl = document.getElementById('workspace-wrapper');
  if (workEl) workEl.classList.remove('hidden');
  updateHeaderUserBar();
  renderExpertPage();
}

function updateHeaderUserBar() {
  const nameEl = document.getElementById('user-display-name');
  if (!nameEl || !state.currentUser) return;
  const email = getUserEmail(fbUser) || state.currentUser.email || '';
  const displayName = formatFullNameWithDegree(state.currentUser.name, state.currentUser.degree) || email || '—';
  nameEl.innerHTML = `
    <div class="text-xs font-bold text-sky-950 leading-tight">${escapeHtml(displayName)}</div>
    ${email ? `<div class="text-[11px] font-mono text-sky-700 leading-tight">${escapeHtml(email)}</div>` : ''}
  `;
}

function stopRealtimeListeners() {
  activeUnsubscribers.forEach(fn => {
    try { fn(); } catch (_) {}
  });
  activeUnsubscribers = [];
}

function formatGoogleAuthError(err) {
  if (!err || !err.code) return 'Đăng nhập bằng Google thất bại. Vui lòng thử lại.';
  switch (err.code) {
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return 'Bạn đã đóng cửa sổ đăng nhập Google trước khi hoàn tất.';
    case 'auth/operation-not-allowed':
      return 'Phương thức đăng nhập bằng Google chưa được kích hoạt trên hệ thống.';
    case 'auth/unauthorized-domain':
      return 'Tên miền hiện tại chưa được cấp phép đăng nhập.';
    case 'auth/network-request-failed':
      return 'Lỗi kết nối mạng. Vui lòng kiểm tra Internet và thử lại.';
    default:
      return `Đăng nhập bằng Google thất bại (${err.code}).`;
  }
}

async function handleGoogleLogin() {
  const errBox = document.getElementById('login-error');
  const btn = document.getElementById('google-login-btn');
  const btnText = document.getElementById('google-login-btn-text');

  if (!auth) {
    showLoginScreen('Chưa kết nối được hệ thống xác thực.');
    return;
  }

  if (errBox) errBox.classList.add('hidden');
  if (btn) btn.disabled = true;
  if (btnText) btnText.textContent = 'Đang kết nối Google...';

  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });

  try {
    await signInWithPopup(auth, provider);
  } catch (err) {
    console.error('Google login error:', err);
    if (err.code === 'auth/popup-blocked') {
      try {
        await signInWithRedirect(auth, provider);
        return;
      } catch (redirErr) {
        console.error('Google redirect login error:', redirErr);
        showLoginScreen(formatGoogleAuthError(redirErr));
      }
    } else {
      showLoginScreen(formatGoogleAuthError(err));
    }
  }
}

function initExpertAuth() {
  if (!firebaseConfig || !firebaseConfig.apiKey) {
    isCloudConnected = false;
    const notice = document.getElementById('firebase-config-notice');
    if (notice) notice.classList.remove('hidden');
    showLoginScreen();
    return;
  }

  try {
    app = initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    isCloudConnected = true;

    getRedirectResult(auth).catch((err) => {
      console.error('Google redirect result error:', err);
      showLoginScreen(formatGoogleAuthError(err));
    });

    let resolvedFirstAuth = false;
    const fallbackTimer = setTimeout(() => {
      if (!resolvedFirstAuth) showLoginScreen();
    }, 6000);

    onAuthStateChanged(auth, async (user) => {
      resolvedFirstAuth = true;
      clearTimeout(fallbackTimer);

      if (!user || user.isAnonymous) {
        if (user && user.isAnonymous) {
          try { await signOut(auth); } catch (_) {}
        }
        fbUser = null;
        state.currentUser = null;
        stopRealtimeListeners();
        showLoginScreen();
        return;
      }

      fbUser = user;
      try {
        await resolveExpertUserProfile(user);
      } catch (err) {
        console.error('Lỗi tải hồ sơ Hội đồng chuyên gia:', err);
        showLoginScreen('Không thể đọc dữ liệu tài khoản từ hệ thống. Vui lòng kiểm tra kết nối và thử lại.');
      }
    });
  } catch (err) {
    console.error('Lỗi khởi tạo Firebase:', err);
    isCloudConnected = false;
    showLoginScreen();
  }
}

async function resolveExpertUserProfile(user) {
  const emailLower = getUserEmail(user);
  const isAllowedCoordinator = isAllowedCoordinatorEmail(emailLower);
  const snap = await getDocs(getAccountsCol());
  const allAccounts = [];
  snap.forEach(d => allAccounts.push({ id: d.id, ...d.data() }));

  let matched = allAccounts.find(
    a => a.id === user.uid || a.authUid === user.uid || (a.email && a.email.trim().toLowerCase() === emailLower)
  );

  if (!matched) {
    showProfileSetupScreen({
      id: user.uid,
      authUid: user.uid,
      email: emailLower,
      role: isAllowedCoordinator ? 'coordinator' : 'expert',
      name: user.displayName || '',
      degree: '',
      specialty: '',
      org: '',
      profileCompleted: false
    });
    return;
  }

  if (!isAllowedCoordinator && (matched.role === 'coordinator' || matched.role === 't12')) {
    matched.role = 'expert';
    try {
      await setDoc(getAccountDoc(matched.id), { role: 'expert' }, { merge: true });
    } catch (_) {}
  }

  if (matched.profileCompleted === false || !String(matched.name || '').trim()) {
    showProfileSetupScreen({
      ...matched,
      role: isAllowedCoordinator ? 'coordinator' : (matched.role || 'expert'),
      authUid: user.uid,
      email: emailLower
    });
    return;
  }

  if (matched.authUid !== user.uid) {
    matched.authUid = user.uid;
    try {
      await setDoc(getAccountDoc(matched.id), { authUid: user.uid }, { merge: true });
    } catch (_) {}
  }

  state.currentUser = matched;
  state.activeSection = 'forward';
  state.filterMode = 'ALL';
  startRealtimeListeners();
  showWorkspace();
}

async function handleProfileSetupSubmit(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (!fbUser || !pendingProfileUser) {
    showLoginScreen('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');
    return;
  }

  const nameEl = document.getElementById('setup-name');
  const degreeEl = document.getElementById('setup-degree');
  const specEl = document.getElementById('setup-specialty');
  const orgEl = document.getElementById('setup-org');
  const errEl = document.getElementById('setup-error');
  const btnEl = document.getElementById('setup-submit-btn');

  const fullName = (nameEl ? nameEl.value : '').trim();
  const degreeVal = (degreeEl ? degreeEl.value : '').trim();
  const specialtyVal = (specEl ? specEl.value : '').trim();
  const orgVal = (orgEl ? orgEl.value : '').trim();

  if (!fullName) {
    if (errEl) {
      errEl.textContent = 'Vui lòng nhập đầy đủ họ và tên của bạn.';
      errEl.classList.remove('hidden');
    }
    if (nameEl) nameEl.focus();
    return;
  }

  if (errEl) errEl.classList.add('hidden');
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Đang lưu thông tin...';
  }

  const lockedEmail = getUserEmail(fbUser) || (pendingProfileUser.email || '').trim().toLowerCase();
  const completedProfile = {
    ...pendingProfileUser,
    id: pendingProfileUser.id || fbUser.uid,
    authUid: fbUser.uid,
    email: lockedEmail,
    role: isAllowedCoordinatorEmail(lockedEmail) ? 'coordinator' : 'expert',
    name: fullName,
    degree: degreeVal,
    specialty: specialtyVal,
    org: orgVal,
    profileCompleted: true
  };

  try {
    if (db) {
      await setDoc(getAccountDoc(completedProfile.id), completedProfile, { merge: true });
    }
    state.currentUser = completedProfile;
    state.activeSection = 'forward';
    state.filterMode = 'ALL';
    pendingProfileUser = null;
    startRealtimeListeners();
    showWorkspace();
    showToast(`Chào mừng ${formatFullNameWithDegree(fullName, degreeVal)}!`, 'success');
  } catch (err) {
    console.error('Lỗi lưu thông tin lần đầu:', err);
    if (errEl) {
      errEl.textContent = 'Không thể lưu thông tin lên hệ thống. Vui lòng thử lại.';
      errEl.classList.remove('hidden');
    }
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Xác nhận & Bắt đầu đánh giá';
    }
  }
}

function openProfileEditModal() {
  if (!state.currentUser) return;
  const nameEl = document.getElementById('edit-profile-name');
  const degreeEl = document.getElementById('edit-profile-degree');
  const specEl = document.getElementById('edit-profile-specialty');
  const orgEl = document.getElementById('edit-profile-org');
  const emailEl = document.getElementById('edit-profile-email');
  const errEl = document.getElementById('edit-profile-error');
  const btnEl = document.getElementById('edit-profile-submit-btn');

  if (nameEl) nameEl.value = state.currentUser.name || '';
  if (degreeEl) degreeEl.value = state.currentUser.degree || '';
  if (specEl) specEl.value = state.currentUser.specialty || '';
  if (orgEl) orgEl.value = state.currentUser.org || '';
  if (emailEl) emailEl.value = getUserEmail(fbUser) || state.currentUser.email || '';
  if (errEl) errEl.classList.add('hidden');
  if (btnEl) {
    btnEl.disabled = false;
    btnEl.textContent = 'Lưu thông tin';
  }
  openModal('profile-edit-modal');
  if (nameEl) setTimeout(() => nameEl.focus(), 50);
}

async function handleProfileEditSubmit(e) {
  if (e && typeof e.preventDefault === 'function') e.preventDefault();
  if (!state.currentUser || !isCloudReady()) {
    showToast('Chưa kết nối máy chủ dữ liệu.', 'error');
    return;
  }

  const nameEl = document.getElementById('edit-profile-name');
  const degreeEl = document.getElementById('edit-profile-degree');
  const specEl = document.getElementById('edit-profile-specialty');
  const orgEl = document.getElementById('edit-profile-org');
  const errEl = document.getElementById('edit-profile-error');
  const btnEl = document.getElementById('edit-profile-submit-btn');

  const fullName = (nameEl ? nameEl.value : '').trim();
  const degreeVal = (degreeEl ? degreeEl.value : '').trim();
  const specialtyVal = (specEl ? specEl.value : '').trim();
  const orgVal = (orgEl ? orgEl.value : '').trim();

  if (!fullName) {
    if (errEl) {
      errEl.textContent = 'Vui lòng nhập đầy đủ họ và tên của bạn.';
      errEl.classList.remove('hidden');
    }
    if (nameEl) nameEl.focus();
    return;
  }

  if (errEl) errEl.classList.add('hidden');
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Đang lưu...';
  }

  const accountId = state.currentUser.id || fbUser.uid;
  const lockedEmail = getUserEmail(fbUser) || (state.currentUser.email || '').trim().toLowerCase();
  const patch = {
    name: fullName,
    degree: degreeVal,
    specialty: specialtyVal,
    org: orgVal,
    email: lockedEmail,
    authUid: fbUser.uid,
    profileCompleted: true
  };

  try {
    await setDoc(getAccountDoc(accountId), patch, { merge: true });
    state.currentUser = { ...state.currentUser, ...patch };
    updateHeaderUserBar();
    closeModal('profile-edit-modal');
    showToast('Đã cập nhật thông tin cá nhân thành công.', 'success');
  } catch (err) {
    console.error('Lỗi cập nhật thông tin cá nhân:', err);
    if (errEl) {
      errEl.textContent = 'Không thể lưu thông tin. Vui lòng thử lại.';
      errEl.classList.remove('hidden');
    }
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Lưu thông tin';
    }
  }
}

async function handleLogout() {
  clearTimeout(autoSaveTimer);
  stopRealtimeListeners();
  pendingProfileUser = null;
  state.currentUser = null;
  state.mySavedEval = { forward: {}, back: {} };
  state.localEvalDrafts = { forward: {}, back: {} };
  state.mySubmittedEvaluations = [];
  try {
    if (auth) await signOut(auth);
  } catch (err) {
    console.error('Sign out error:', err);
  }
  showLoginScreen();
  showToast('Đã đăng xuất khỏi tài khoản.', 'info');
}

// ============================================================================
// 5. ĐỒNG BỘ THỜI GIAN THỰC FIRESTORE
// ============================================================================
function startRealtimeListeners() {
  stopRealtimeListeners();
  if (!db || !fbUser) return;

  const myKey = getMyExpertKey();
  const myEmail = getUserEmail(fbUser) || ((state.currentUser && state.currentUser.email) || '').trim().toLowerCase();

  // 1. Lắng nghe hồ sơ cá nhân
  const unsubMe = onSnapshot(
    getAccountDoc(myKey),
    (snap) => {
      if (snap.exists()) {
        state.currentUser = { id: snap.id, ...snap.data() };
        updateHeaderUserBar();
      }
    },
    (err) => console.error('Account snapshot error:', err)
  );

  // 2. Lắng nghe mục gốc & các bản tổng hợp (t12, bt1, bt2, preFinal...)
  const unsubItems = onSnapshot(
    getItemsCol(),
    (snap) => {
      snap.forEach(d => {
        const id = d.id;
        const incoming = d.data();
        if (state.items[id]) {
          state.items[id] = { ...state.items[id], ...incoming };
        } else {
          state.items[id] = {
            id,
            order: incoming.order ?? Object.keys(state.items).length,
            group: incoming.group || 'CUSTOM',
            groupLabel: incoming.groupLabel || 'Mục bổ sung',
            source: incoming.source || '',
            ...incoming
          };
        }
      });
      if (state.currentUser) smartRefreshUI();
    },
    (err) => console.error('Items snapshot error:', err)
  );

  // 3. Lắng nghe bản chụp cũ (beaton_meta/submissions) nếu có
  const unsubLegacySubs = onSnapshot(
    getLegacySubmissionsDoc(),
    (snap) => {
      state.legacySubmissions = snap.exists() ? (snap.data() || {}) : {};
      if (state.currentUser) smartRefreshUI();
    },
    (err) => console.error('Legacy submissions snapshot error:', err)
  );

  // 4. Lắng nghe bản nháp đánh giá của chính chuyên gia
  const unsubExpertDraft = onSnapshot(
    getExpertDraftDoc(myKey),
    (snap) => {
      if (snap.exists()) {
        const d = snap.data() || {};
        state.mySavedEval = {
          forward: d.forward && typeof d.forward === 'object' ? { ...d.forward } : {},
          back: d.back && typeof d.back === 'object' ? { ...d.back } : {}
        };
      } else {
        state.mySavedEval = { forward: {}, back: {} };
      }
      if (state.currentUser) smartRefreshUI();
    },
    (err) => console.error('Expert draft snapshot error:', err)
  );

  // 5. Lắng nghe lịch sử bản dịch xuôi, dịch ngược và lịch sử đánh giá đã gửi của tôi
  const unsubHistory = onSnapshot(
    getSubmissionHistoryCol(),
    (snap) => {
      const forwardSubs = [];
      const backSubs = [];
      const myEvals = [];

      snap.forEach(d => {
        const rec = { id: d.id, ...d.data() };
        const rk = String(rec.roleKey || '').trim().toLowerCase();

        if (!rk || rk === 'forward' || rk === 't1' || rk === 't2') {
          forwardSubs.push(rec);
        } else if (rk === 'back' || rk === 'bt1' || rk === 'bt2') {
          backSubs.push(rec);
        } else if (rk === 'expert_forward' || rk === 'expert_back') {
          const recEmail = String(rec.submittedByEmail || '').trim().toLowerCase();
          const isMine =
            (rec.expertKey && (rec.expertKey === myKey || rec.expertKey === fbUser.uid)) ||
            (rec.submittedByUid && rec.submittedByUid === fbUser.uid) ||
            (recEmail && myEmail && recEmail === myEmail);
          if (isMine) myEvals.push(rec);
        }
      });

      const byNewest = (a, b) => getTimestampMs(b.serverTimestamp || b.submittedAt) - getTimestampMs(a.serverTimestamp || a.submittedAt);
      forwardSubs.sort(byNewest);
      backSubs.sort(byNewest);
      myEvals.sort(byNewest);

      state.forwardTranslationHistory = forwardSubs;
      state.backTranslationHistory = backSubs;
      state.mySubmittedEvaluations = myEvals;

      if (state.currentUser) {
        smartRefreshUI();
        const modal = document.getElementById('submitted-preview-modal');
        if (modal && !modal.classList.contains('hidden')) {
          renderSubmittedModalContent();
        }
      }
    },
    (err) => console.error('Submission history snapshot error:', err)
  );

  activeUnsubscribers = [unsubMe, unsubItems, unsubLegacySubs, unsubExpertDraft, unsubHistory];
}

function smartRefreshUI() {
  const activeEl = document.activeElement;
  const isTyping = activeEl && (activeEl.tagName === 'TEXTAREA' || activeEl.tagName === 'INPUT');
  if (!isTyping) {
    renderExpertPage();
    return;
  }
  const sec = state.activeSection;
  document.querySelectorAll('[data-bind-eval]').forEach(el => {
    if (el === activeEl) return;
    const [sectionKey, itemId] = el.getAttribute('data-bind-eval').split(':');
    if (sectionKey !== sec) return;
    const hasLocal = state.localEvalDrafts[sec] && state.localEvalDrafts[sec][itemId] && ('comment' in state.localEvalDrafts[sec][itemId]);
    if (!hasLocal) {
      const savedComment = (state.mySavedEval[sec] && state.mySavedEval[sec][itemId] && state.mySavedEval[sec][itemId].comment) || '';
      if (el.value !== savedComment) {
        el.value = savedComment;
        autoResizeTextarea(el);
      }
    }
  });
  updateLiveEvaluationSummaryUI();
}

// ============================================================================
// 6. NGUỒN BẢN DỊCH HIỂN THỊ CHO PHẦN DỊCH XUÔI & PHẦN DỊCH NGƯỢC
// ============================================================================
function getForwardTranslationSources() {
  const orderedIds = getOrderedItemIds();
  const sources = [];

  // 1. Bản tổng hợp T-12 (nếu có trong beaton_items)
  const hasT12 = orderedIds.some(id => String((state.items[id] && state.items[id].t12) || '').trim().length > 0);
  if (hasT12) {
    sources.push({
      key: 'ITEM_T12',
      label: 'Bản tổng hợp Tiếng Việt (T-12)',
      getText: (id) => stripLeadingNumber((state.items[id] && state.items[id].t12) || '')
    });
  }

  // 2. Bản mới nhất của từng người dịch xuôi trong beaton_submission_history
  const seenSenders = new Set();
  state.forwardTranslationHistory.forEach(sub => {
    const senderKey = sub.translatorKey || String(sub.submittedByEmail || '').toLowerCase() || sub.submittedBy || sub.id;
    if (seenSenders.has(senderKey)) return;
    seenSenders.add(senderKey);
    const senderLabel = formatFullNameWithDegree(sub.submittedBy || '', sub.submittedByDegree || '') || sub.submittedByEmail || 'Người dịch xuôi';
    sources.push({
      key: `SUB_${sub.id}`,
      label: `Bản dịch xuôi — ${senderLabel}`,
      getText: (id) => stripLeadingNumber((sub.snapshot && sub.snapshot[id] && sub.snapshot[id].text) || '')
    });
  });

  // 3. Dự phòng: T1 / T2 lưu trực tiếp trong beaton_items hoặc beaton_meta/submissions
  ['t1', 't2'].forEach(rk => {
    const hasLegacy = state.legacySubmissions[rk] && state.legacySubmissions[rk].snapshot;
    const hasItemVal = orderedIds.some(id => String((state.items[id] && state.items[id][rk]) || '').trim().length > 0);
    if (hasLegacy || hasItemVal) {
      sources.push({
        key: `FIELD_${rk}`,
        label: `Bản dịch xuôi ${rk.toUpperCase()}`,
        getText: (id) => {
          const legVal = hasLegacy && state.legacySubmissions[rk].snapshot[id] && state.legacySubmissions[rk].snapshot[id].text;
          return stripLeadingNumber(legVal || (state.items[id] && state.items[id][rk]) || '');
        }
      });
    }
  });

  return sources;
}

function getBackTranslationSources() {
  const orderedIds = getOrderedItemIds();
  const sources = [];

  // 1. Các bản dịch ngược đã gửi trong beaton_submission_history
  const seenSenders = new Set();
  state.backTranslationHistory.forEach(sub => {
    const senderKey = sub.translatorKey || String(sub.submittedByEmail || '').toLowerCase() || sub.submittedBy || sub.id;
    if (seenSenders.has(senderKey)) return;
    seenSenders.add(senderKey);
    const roleTag = sub.roleKey && sub.roleKey !== 'back' ? ` (${String(sub.roleKey).toUpperCase()})` : '';
    const senderLabel = formatFullNameWithDegree(sub.submittedBy || '', sub.submittedByDegree || '') || sub.submittedByEmail || 'Người dịch ngược';
    sources.push({
      key: `SUB_${sub.id}`,
      label: `Bản dịch ngược${roleTag} — ${senderLabel}`,
      getText: (id) => stripLeadingNumber((sub.snapshot && sub.snapshot[id] && sub.snapshot[id].text) || '')
    });
  });

  // 2. Dự phòng: BT1 / BT2 lưu trong beaton_items hoặc beaton_meta/submissions
  ['bt1', 'bt2'].forEach(rk => {
    const hasLegacy = state.legacySubmissions[rk] && state.legacySubmissions[rk].snapshot;
    const hasItemVal = orderedIds.some(id => String((state.items[id] && state.items[id][rk]) || '').trim().length > 0);
    if (hasLegacy || hasItemVal) {
      sources.push({
        key: `FIELD_${rk}`,
        label: `Bản dịch ngược ${rk.toUpperCase()}`,
        getText: (id) => {
          const legVal = hasLegacy && state.legacySubmissions[rk].snapshot[id] && state.legacySubmissions[rk].snapshot[id].text;
          return stripLeadingNumber(legVal || (state.items[id] && state.items[id][rk]) || '');
        }
      });
    }
  });

  return sources;
}

function resolveActiveForwardSource() {
  const list = getForwardTranslationSources();
  if (list.length === 0) return null;
  if (state.selectedForwardSourceKey !== 'AUTO') {
    const found = list.find(s => s.key === state.selectedForwardSourceKey);
    if (found) return found;
  }
  return list[0];
}

function resolveActiveBackSource() {
  const list = getBackTranslationSources();
  if (list.length === 0) return null;
  if (state.selectedBackSourceKey !== 'AUTO') {
    const found = list.find(s => s.key === state.selectedBackSourceKey);
    if (found) return found;
  }
  return list[0];
}

// Lấy cặp nội dung (TIẾNG ANH, TIẾNG VIỆT) cho từng dòng theo phần đang chọn
function getRowTexts(sectionKey, itemId) {
  const item = state.items[itemId] || {};
  const forwardSrc = resolveActiveForwardSource();
  const vietnameseText = forwardSrc ? forwardSrc.getText(itemId) : '';

  if (sectionKey === 'forward') {
    return {
      english: toSentenceCase(stripLeadingNumber(item.source || '')),
      vietnamese: vietnameseText
    };
  }

  // Phần Dịch ngược: TIẾNG ANH là bản dịch ngược tiếng Anh, TIẾNG VIỆT là bản tiếng Việt được đem đi dịch ngược
  const backSrc = resolveActiveBackSource();
  const backEnglishText = backSrc ? backSrc.getText(itemId) : '';
  return {
    english: backEnglishText,
    vietnamese: vietnameseText
  };
}

// ============================================================================
// 7. QUẢN LÝ ĐIỂM SỐ, RÀNG BUỘC GÓP Ý (1–3 BẮT BUỘC, 4 KHÔNG CẦN) & TỰ ĐỘNG LƯU
// ============================================================================
function getSavedEvalEntry(sectionKey, itemId) {
  const secMap = state.mySavedEval[sectionKey] || {};
  return secMap[itemId] || { score: null, comment: '', updatedAt: '' };
}

function getEvalEntry(sectionKey, itemId) {
  const saved = getSavedEvalEntry(sectionKey, itemId);
  const local = (state.localEvalDrafts[sectionKey] && state.localEvalDrafts[sectionKey][itemId]) || {};
  return {
    score: 'score' in local ? local.score : (saved.score ?? null),
    comment: 'comment' in local ? local.comment : (saved.comment || '')
  };
}

// Kiểm tra trạng thái hợp lệ của 1 mục:
// - Chưa chấm điểm -> 'unscored'
// - Điểm 1–3 mà góp ý rỗng -> 'needs_comment' (KHÔNG hợp lệ)
// - Điểm 1–3 đã có góp ý hoặc Điểm 4 -> 'complete' (Hợp lệ)
function getItemEvalStatus(sectionKey, itemId) {
  const entry = getEvalEntry(sectionKey, itemId);
  const scoreNum = Number(entry.score);
  if (!scoreNum || scoreNum < 1 || scoreNum > 4) {
    return 'unscored';
  }
  if (scoreNum >= 1 && scoreNum <= 3 && !String(entry.comment || '').trim()) {
    return 'needs_comment';
  }
  return 'complete';
}

function calcSectionProgress(sectionKey) {
  const ids = getOrderedItemIds();
  const total = ids.length;
  let completed = 0;
  let needsComment = 0;
  let unscored = 0;

  ids.forEach(id => {
    const st = getItemEvalStatus(sectionKey, id);
    if (st === 'complete') completed += 1;
    else if (st === 'needs_comment') needsComment += 1;
    else unscored += 1;
  });

  const percent = total > 0 ? Math.round((completed / total) * 100) : 0;
  return { total, completed, needsComment, unscored, unfinished: total - completed, percent };
}

function getDirtyEvalCount() {
  let cnt = 0;
  ['forward', 'back'].forEach(sec => {
    const map = state.localEvalDrafts[sec] || {};
    Object.values(map).forEach(d => {
      if (d && Object.keys(d).length > 0) cnt += 1;
    });
  });
  return cnt;
}

function setAutoSaveStatusUI(status, detail = '') {
  const el = document.getElementById('auto-save-status');
  if (!el) return;
  if (status === 'saving') {
    el.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-amber-50 text-amber-800 border border-amber-200';
    el.innerHTML = `<span class="w-2 h-2 rounded-full bg-amber-500 animate-pulse"></span><span>Đang tự động lưu...</span>`;
  } else if (status === 'error') {
    el.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-rose-50 text-rose-700 border border-rose-200';
    el.innerHTML = `<span class="w-2 h-2 rounded-full bg-rose-500"></span><span>${escapeHtml(detail || 'Lỗi tự động lưu')}</span>`;
  } else {
    el.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200';
    el.innerHTML = `<span class="w-2 h-2 rounded-full bg-emerald-500"></span><span>${escapeHtml(detail || 'Đã tự động lưu')}</span>`;
  }
}

function scheduleAutoSave() {
  if (getDirtyEvalCount() > 0) {
    setAutoSaveStatusUI('saving');
    clearTimeout(autoSaveTimer);
    autoSaveTimer = setTimeout(() => {
      flushAutoSaveEvaluations();
    }, 600);
  } else {
    clearTimeout(autoSaveTimer);
    setAutoSaveStatusUI('saved');
  }
}

function updateRowVisualState(sectionKey, itemId) {
  const entry = getEvalEntry(sectionKey, itemId);
  const status = getItemEvalStatus(sectionKey, itemId);
  const scoreNum = Number(entry.score || 0);
  const rubric = getRubricItem(scoreNum);

  // 1. Cập nhật màu số STT
  const numEl = document.getElementById(`row-num-${itemId}`);
  if (numEl) {
    if (status === 'complete') numEl.className = 'text-xs font-bold text-emerald-700';
    else if (status === 'needs_comment') numEl.className = 'text-xs font-bold text-rose-600';
    else numEl.className = 'text-xs font-bold text-slate-500';
  }

  // 2. Cập nhật trạng thái 4 nút điểm 1–4
  SCORE_RUBRIC.forEach(r => {
    const btn = document.getElementById(`score-btn-${itemId}-${r.score}`);
    if (!btn) return;
    const isActive = scoreNum === r.score;
    btn.className = `w-9 h-9 rounded-lg border text-sm font-bold transition flex items-center justify-center ${
      isActive ? r.activeClass : r.idleClass
    }`;
    btn.setAttribute('aria-pressed', isActive ? 'true' : 'false');
  });

  // 3. Cập nhật nhãn mức độ dưới 4 nút điểm
  const labelEl = document.getElementById(`score-level-label-${itemId}`);
  if (labelEl) {
    if (rubric) {
      labelEl.className = `inline-block mt-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${rubric.badgeClass}`;
      labelEl.textContent = rubric.level;
    } else {
      labelEl.className = 'inline-block mt-1.5 text-[11px] font-medium text-slate-400';
      labelEl.textContent = 'Chưa chấm điểm';
    }
  }

  // 4. Cập nhật viền ô góp ý & thông báo bắt buộc góp ý (điểm 1–3)
  const commentCell = document.getElementById(`comment-cell-${itemId}`);
  const reqNotice = document.getElementById(`comment-required-notice-${itemId}`);
  if (commentCell) {
    if (status === 'needs_comment') {
      commentCell.classList.add('bg-rose-50/70', 'ring-2', 'ring-inset', 'ring-rose-300');
      commentCell.classList.remove('bg-white');
    } else {
      commentCell.classList.remove('bg-rose-50/70', 'ring-2', 'ring-inset', 'ring-rose-300');
      commentCell.classList.add('bg-white');
    }
  }
  if (reqNotice) {
    if (status === 'needs_comment') {
      reqNotice.classList.remove('hidden');
    } else {
      reqNotice.classList.add('hidden');
    }
  }
}

function updateLiveEvaluationSummaryUI() {
  const sec = state.activeSection;
  const curProg = calcSectionProgress(sec);
  const fwdProg = calcSectionProgress('forward');
  const backProg = calcSectionProgress('back');

  const badge = document.getElementById('section-progress-badge');
  if (badge) {
    badge.textContent = `${curProg.completed}/${curProg.total} (${curProg.percent}%)`;
  }

  const fwdTabCount = document.getElementById('tab-count-forward');
  if (fwdTabCount) fwdTabCount.textContent = `${fwdProg.completed}/${fwdProg.total}`;

  const backTabCount = document.getElementById('tab-count-back');
  if (backTabCount) backTabCount.textContent = `${backProg.completed}/${backProg.total}`;

  const filterAllEl = document.getElementById('filter-count-all');
  if (filterAllEl) filterAllEl.textContent = String(curProg.total);

  const filterUnfEl = document.getElementById('filter-count-unfinished');
  if (filterUnfEl) filterUnfEl.textContent = String(curProg.unfinished);

  const filterNeedEl = document.getElementById('filter-count-needs-comment');
  if (filterNeedEl) filterNeedEl.textContent = String(curProg.needsComment);

  const submitBtn = document.getElementById('btn-submit-evaluation');
  if (submitBtn) {
    const isAllDone = curProg.total > 0 && curProg.completed >= curProg.total;
    submitBtn.className = `px-4 py-2 text-sm font-bold rounded-xl shadow-sm transition ${
      isAllDone ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
    }`;
    submitBtn.title = isAllDone
      ? 'Gửi kết quả đánh giá cho Điều phối viên'
      : 'Cần chấm đủ 24 mục và điền đủ góp ý cho các mục 1–3 điểm trước khi gửi';
  }
}

function selectScore(itemId, scoreVal) {
  const sec = state.activeSection;
  const saved = getSavedEvalEntry(sec, itemId);
  const nextScore = Number(scoreVal);

  if (!state.localEvalDrafts[sec][itemId]) state.localEvalDrafts[sec][itemId] = {};
  if (Number(saved.score || 0) === nextScore) {
    delete state.localEvalDrafts[sec][itemId].score;
    if (Object.keys(state.localEvalDrafts[sec][itemId]).length === 0) {
      delete state.localEvalDrafts[sec][itemId];
    }
  } else {
    state.localEvalDrafts[sec][itemId].score = nextScore;
  }

  updateRowVisualState(sec, itemId);
  updateLiveEvaluationSummaryUI();
  scheduleAutoSave();

  // Nếu chọn 1–3 điểm mà chưa có góp ý -> tự động đưa con trỏ vào ô Góp ý chỉnh sửa cho tiện nhập
  if (nextScore >= 1 && nextScore <= 3) {
    const entry = getEvalEntry(sec, itemId);
    if (!String(entry.comment || '').trim()) {
      const ta = document.getElementById(`comment-input-${itemId}`);
      if (ta) ta.focus();
    }
  }
}

function updateComment(itemId, value) {
  const sec = state.activeSection;
  const saved = getSavedEvalEntry(sec, itemId);

  if (!state.localEvalDrafts[sec][itemId]) state.localEvalDrafts[sec][itemId] = {};
  if ((saved.comment || '') === value) {
    delete state.localEvalDrafts[sec][itemId].comment;
    if (Object.keys(state.localEvalDrafts[sec][itemId]).length === 0) {
      delete state.localEvalDrafts[sec][itemId];
    }
  } else {
    state.localEvalDrafts[sec][itemId].comment = value;
  }

  updateRowVisualState(sec, itemId);
  updateLiveEvaluationSummaryUI();
  scheduleAutoSave();
}

async function flushAutoSaveEvaluations() {
  clearTimeout(autoSaveTimer);
  if (getDirtyEvalCount() === 0) {
    setAutoSaveStatusUI('saved');
    return;
  }
  if (!isCloudReady()) {
    setAutoSaveStatusUI('error', 'Chưa kết nối máy chủ');
    return;
  }
  if (isAutoSaving) {
    hasQueuedAutoSave = true;
    return;
  }

  isAutoSaving = true;
  setAutoSaveStatusUI('saving');

  const myKey = getMyExpertKey();
  const nowIso = new Date().toISOString();
  const payload = {
    expertId: myKey,
    expertName: formatFullNameWithDegree(state.currentUser && state.currentUser.name, state.currentUser && state.currentUser.degree) || (state.currentUser && state.currentUser.email) || '',
    expertEmail: getUserEmail(fbUser) || (state.currentUser && state.currentUser.email) || '',
    updatedAt: nowIso
  };
  const sentSnapshot = { forward: {}, back: {} };

  ['forward', 'back'].forEach(sec => {
    const draftsMap = state.localEvalDrafts[sec] || {};
    const dirtyIds = Object.keys(draftsMap).filter(id => draftsMap[id] && Object.keys(draftsMap[id]).length > 0);
    if (dirtyIds.length > 0) {
      payload[sec] = {};
      dirtyIds.forEach(id => {
        const prev = getSavedEvalEntry(sec, id);
        const draft = draftsMap[id];
        payload[sec][id] = {
          score: 'score' in draft ? draft.score : (prev.score ?? null),
          comment: 'comment' in draft ? draft.comment : (prev.comment || ''),
          updatedAt: nowIso
        };
        sentSnapshot[sec][id] = { ...draft };
      });
    }
  });

  try {
    await setDoc(getExpertDraftDoc(myKey), payload, { merge: true });

    ['forward', 'back'].forEach(sec => {
      if (payload[sec]) {
        if (!state.mySavedEval[sec]) state.mySavedEval[sec] = {};
        Object.assign(state.mySavedEval[sec], payload[sec]);
      }
      Object.entries(sentSnapshot[sec]).forEach(([id, sentDraft]) => {
        if (!state.localEvalDrafts[sec][id]) return;
        Object.entries(sentDraft).forEach(([prop, sentVal]) => {
          if (state.localEvalDrafts[sec][id][prop] === sentVal) {
            delete state.localEvalDrafts[sec][id][prop];
          }
        });
        if (Object.keys(state.localEvalDrafts[sec][id]).length === 0) {
          delete state.localEvalDrafts[sec][id];
        }
      });
    });

    const savedTime = new Date(nowIso).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
    setAutoSaveStatusUI('saved', `Đã tự động lưu lúc ${savedTime}`);
  } catch (err) {
    console.error('Error auto-saving expert evaluations:', err);
    setAutoSaveStatusUI('error', 'Lỗi tự động lưu');
  } finally {
    isAutoSaving = false;
    if (hasQueuedAutoSave || getDirtyEvalCount() > 0) {
      hasQueuedAutoSave = false;
      clearTimeout(autoSaveTimer);
      autoSaveTimer = setTimeout(() => {
        flushAutoSaveEvaluations();
      }, 400);
    }
  }
}

function autoResizeTextarea(el) {
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight}px`;
}

function focusCellTextarea(tdEl) {
  if (!tdEl) return;
  const ta = tdEl.querySelector('textarea');
  if (ta && document.activeElement !== ta) ta.focus();
}

// ============================================================================
// 8. GỬI ĐÁNH GIÁ CHÍNH THỨC (KIỂM TRA CHẶT ĐIỂM 1–3 BẮT BUỘC GÓP Ý)
// ============================================================================
function confirmSubmitEvaluation() {
  if (!isCloudReady()) {
    showToast('Chưa kết nối máy chủ dữ liệu.', 'error');
    return;
  }

  const sec = state.activeSection;
  const secLabel = sec === 'forward' ? 'Phần Dịch xuôi' : 'Phần Dịch ngược';
  const orderedIds = getOrderedItemIds();
  const unscoredList = [];
  const missingCommentList = [];

  orderedIds.forEach((id, idx) => {
    const st = getItemEvalStatus(sec, id);
    if (st === 'unscored') unscoredList.push({ id, stt: idx + 1 });
    else if (st === 'needs_comment') missingCommentList.push({ id, stt: idx + 1 });
  });

  if (unscoredList.length > 0 || missingCommentList.length > 0) {
    const parts = [];
    if (unscoredList.length > 0) {
      const preview = unscoredList.slice(0, 6).map(x => x.stt).join(', ') + (unscoredList.length > 6 ? '...' : '');
      parts.push(`chưa chấm điểm ${unscoredList.length} mục (STT: ${preview})`);
    }
    if (missingCommentList.length > 0) {
      const preview = missingCommentList.slice(0, 6).map(x => x.stt).join(', ') + (missingCommentList.length > 6 ? '...' : '');
      parts.push(`còn ${missingCommentList.length} mục điểm 1–3 bắt buộc điền góp ý (STT: ${preview})`);
    }

    showToast(`Không thể gửi ${secLabel}: ${parts.join('; ')}.`, 'error');

    // Chuyển bộ lọc về "Tất cả" nếu mục lỗi đang bị ẩn rồi cuộn tới mục lỗi đầu tiên
    const firstIssue = missingCommentList[0] || unscoredList[0];
    if (firstIssue) {
      const focusFirstIssue = () => {
        const rowEl = document.getElementById(`eval-row-${firstIssue.id}`);
        if (rowEl) rowEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
        if (missingCommentList.length > 0) {
          const ta = document.getElementById(`comment-input-${firstIssue.id}`);
          if (ta) setTimeout(() => ta.focus(), 250);
        }
      };

      if (!document.getElementById(`eval-row-${firstIssue.id}`)) {
        state.filterMode = 'ALL';
        renderExpertPage();
        setTimeout(focusFirstIssue, 100);
      } else {
        focusFirstIssue();
      }
    }
    return;
  }

  // Tính điểm trung bình nhanh để hiển thị trong hộp thoại xác nhận
  let sumScore = 0;
  let countHigh = 0;
  orderedIds.forEach(id => {
    const sc = Number(getEvalEntry(sec, id).score || 0);
    sumScore += sc;
    if (sc >= 3) countHigh += 1;
  });
  const avgScore = (sumScore / orderedIds.length).toFixed(2);
  const agreeRate = Math.round((countHigh / orderedIds.length) * 100);

  openConfirmDialog(
    `Xác nhận gửi đánh giá — ${secLabel}`,
    `Bạn đã hoàn thành đánh giá đầy đủ ${orderedIds.length}/${orderedIds.length} mục cho ${secLabel}.\n• Điểm trung bình: ${avgScore}/4\n• Tỷ lệ mục đạt mức Phù hợp trở lên (3–4 điểm): ${countHigh}/${orderedIds.length} (${agreeRate}%)\n\nBạn có chắc chắn muốn gửi kết quả đánh giá này?`,
    async () => {
      try {
        clearTimeout(autoSaveTimer);
        await flushAutoSaveEvaluations();

        const myKey = getMyExpertKey();
        const nowIso = new Date().toISOString();
        const snapshot = {};

        orderedIds.forEach(id => {
          const entry = getEvalEntry(sec, id);
          const texts = getRowTexts(sec, id);
          const scoreNum = Number(entry.score);
          const rb = getRubricItem(scoreNum);
          snapshot[id] = {
            english: texts.english || '',
            vietnamese: texts.vietnamese || '',
            score: scoreNum,
            level: rb ? rb.level : '',
            comment: String(entry.comment || '').trim()
          };
        });

        const versionId = `expert_${sec}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const fullDisplayName = formatFullNameWithDegree(
          state.currentUser && state.currentUser.name,
          state.currentUser && state.currentUser.degree
        ) || (state.currentUser && state.currentUser.email) || 'Thành viên Hội đồng';

        const activeSrc = sec === 'forward' ? resolveActiveForwardSource() : resolveActiveBackSource();

        const baseRecord = {
          id: versionId,
          roleKey: sec === 'forward' ? 'expert_forward' : 'expert_back',
          evaluationSection: sec,
          evaluationSectionLabel: secLabel,
          sourceVersionLabel: activeSrc ? activeSrc.label : '',
          expertKey: myKey,
          submitted: true,
          submittedAt: nowIso,
          submittedBy: fullDisplayName,
          submittedByDegree: (state.currentUser && state.currentUser.degree) || '',
          submittedByEmail: getUserEmail(fbUser) || (state.currentUser && state.currentUser.email) || '',
          submittedByUid: (fbUser && fbUser.uid) || '',
          completedCount: orderedIds.length,
          totalCount: orderedIds.length,
          averageScore: Number(avgScore),
          snapshot
        };

        await setDoc(getSubmissionHistoryDoc(versionId), {
          ...baseRecord,
          serverTimestamp: serverTimestamp()
        });

        state.mySubmittedEvaluations = [
          baseRecord,
          ...state.mySubmittedEvaluations.filter(x => x.id !== versionId)
        ];

        renderExpertPage();
        showToast(`Đã gửi kết quả đánh giá ${secLabel} thành công!`, 'success');
      } catch (err) {
        console.error('Submit evaluation error:', err);
        showToast('Lỗi khi gửi kết quả đánh giá lên hệ thống.', 'error');
      }
    }
  );
}

// ============================================================================
// 9. RENDER GIAO DIỆN CHÍNH (HƯỚNG DẪN 1–4 + 2 PHẦN DỊCH XUÔI / DỊCH NGƯỢC)
// ============================================================================
function switchSection(sectionKey) {
  if (sectionKey !== 'forward' && sectionKey !== 'back') return;
  flushAutoSaveEvaluations();
  state.activeSection = sectionKey;
  state.filterMode = 'ALL';
  renderExpertPage();
}

function setFilterMode(mode) {
  state.filterMode = mode;
  renderExpertPage();
}

function toggleGuidePanel() {
  state.guideOpen = !state.guideOpen;
  renderExpertPage();
}

function changeSourceVersion(sectionKey, sourceKey) {
  if (sectionKey === 'forward') state.selectedForwardSourceKey = sourceKey || 'AUTO';
  else state.selectedBackSourceKey = sourceKey || 'AUTO';
  renderExpertPage();
}

function getFilteredItemIds(sectionKey) {
  return getOrderedItemIds().filter(id => {
    const st = getItemEvalStatus(sectionKey, id);
    if (state.filterMode === 'UNFINISHED') return st !== 'complete';
    if (state.filterMode === 'NEEDS_COMMENT') return st === 'needs_comment';
    return true;
  });
}

function renderSectionSubmissionBadge(sectionKey) {
  const targetRoleKey = sectionKey === 'forward' ? 'expert_forward' : 'expert_back';
  const list = state.mySubmittedEvaluations.filter(s => s.roleKey === targetRoleKey);
  if (list.length > 0) {
    const latestTime = formatSavedTime(list[0].serverTimestamp || list[0].submittedAt);
    return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">✓ Đã gửi ${list.length} bản (mới nhất: ${latestTime})</span>`;
  }
  return `<span class="inline-flex items-center gap-1 px-2.5 py-0.5 text-xs font-semibold rounded-full bg-amber-50 text-amber-800 border border-amber-200">Chưa gửi đánh giá</span>`;
}

function renderRubricGuideCard() {
  return `
    <div class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
      <button
        type="button"
        onclick="toggleGuidePanel()"
        class="w-full px-5 py-3.5 bg-sky-100/70 hover:bg-sky-100 text-left flex flex-wrap items-center justify-between gap-2 transition"
      >
        <div class="flex items-center gap-2">
          <span class="inline-flex items-center justify-center w-6 h-6 rounded-lg bg-sky-500 text-white text-xs font-bold">i</span>
          <h3 class="text-sm sm:text-base font-bold text-sky-950">Hướng dẫn thang điểm đánh giá mức độ phù hợp (1 – 4 điểm)</h3>
        </div>
        <span class="text-xs font-semibold text-sky-800">
          ${state.guideOpen ? 'Thu gọn ▲' : 'Mở hướng dẫn ▼'}
        </span>
      </button>

      ${state.guideOpen ? `
        <div class="p-4 sm:p-5 space-y-3">
          <div class="overflow-x-auto rounded-xl border border-sky-200">
            <table class="w-full border-collapse text-sm">
              <thead>
                <tr class="bg-sky-50 text-sky-950 border-b border-sky-200 text-xs sm:text-sm font-bold">
                  <th class="border-r border-sky-200 px-3 py-2.5 text-center align-middle w-20">Điểm</th>
                  <th class="border-r border-sky-200 px-4 py-2.5 text-left align-middle w-44">Mức độ</th>
                  <th class="px-4 py-2.5 text-left align-middle">Ý nghĩa</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-sky-100">
                ${SCORE_RUBRIC.map(r => `
                  <tr class="hover:bg-sky-50/40">
                    <td class="border-r border-sky-200 px-3 py-2.5 text-center align-middle">
                      <span class="inline-flex items-center justify-center w-7 h-7 rounded-lg border font-bold text-sm ${r.badgeClass}">${r.score}</span>
                    </td>
                    <td class="border-r border-sky-200 px-4 py-2.5 text-left align-middle font-bold text-sky-950">${escapeHtml(r.level)}</td>
                    <td class="px-4 py-2.5 text-left align-middle text-slate-700 leading-relaxed">${escapeHtml(r.meaning)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
          <div class="flex flex-wrap items-center gap-2 text-xs sm:text-sm text-sky-900 bg-amber-50/80 border border-amber-200 rounded-xl px-4 py-2.5">
            <span class="font-bold text-amber-900">Quy định góp ý:</span>
            <span>Các mục đánh giá từ <strong>1 đến 3 điểm bắt buộc phải điền Góp ý chỉnh sửa</strong>; mục đánh giá <strong>4 điểm (Rất phù hợp) không cần góp ý</strong>.</span>
          </div>
        </div>
      ` : ''}
    </div>
  `;
}

function renderExpertPage() {
  const main = document.getElementById('app-content');
  if (!main || !state.currentUser) return;

  const sec = state.activeSection;
  const secLabel = sec === 'forward' ? 'Phần Dịch xuôi' : 'Phần Dịch ngược';
  const orderedIds = getOrderedItemIds();
  const fwdProg = calcSectionProgress('forward');
  const backProg = calcSectionProgress('back');
  const curProg = sec === 'forward' ? fwdProg : backProg;
  const filteredIds = getFilteredItemIds(sec);
  const isAllDone = curProg.total > 0 && curProg.completed >= curProg.total;

  const targetRoleKey = sec === 'forward' ? 'expert_forward' : 'expert_back';
  const hasSubmittedThisPart = state.mySubmittedEvaluations.some(s => s.roleKey === targetRoleKey);

  // Nguồn bản dịch để chọn khi có nhiều bản dịch đã nộp
  const forwardSources = getForwardTranslationSources();
  const backSources = getBackTranslationSources();
  const activeForwardSource = resolveActiveForwardSource();
  const activeBackSource = resolveActiveBackSource();

  const sourceSelectorHtml = (() => {
    if (sec === 'forward' && forwardSources.length > 1) {
      return `
        <div class="flex items-center gap-2 text-xs">
          <label for="source-version-select" class="font-semibold text-sky-900 whitespace-nowrap">Bản dịch xuôi:</label>
          <select id="source-version-select" onchange="changeSourceVersion('forward', this.value)" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-sky-950 font-medium focus:ring-2 focus:ring-sky-400 outline-none">
            ${forwardSources.map(s => `<option value="${escapeAttr(s.key)}" ${activeForwardSource && activeForwardSource.key === s.key ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('')}
          </select>
        </div>
      `;
    }
    if (sec === 'back' && backSources.length > 1) {
      return `
        <div class="flex items-center gap-2 text-xs">
          <label for="source-version-select" class="font-semibold text-sky-900 whitespace-nowrap">Bản dịch ngược:</label>
          <select id="source-version-select" onchange="changeSourceVersion('back', this.value)" class="px-3 py-1.5 rounded-xl border border-sky-200 bg-white text-sky-950 font-medium focus:ring-2 focus:ring-sky-400 outline-none">
            ${backSources.map(s => `<option value="${escapeAttr(s.key)}" ${activeBackSource && activeBackSource.key === s.key ? 'selected' : ''}>${escapeHtml(s.label)}</option>`).join('')}
          </select>
        </div>
      `;
    }
    return '';
  })();

  const rowsHtml = filteredIds.map(id => {
    const stt = orderedIds.indexOf(id) + 1;
    const texts = getRowTexts(sec, id);
    const entry = getEvalEntry(sec, id);
    const status = getItemEvalStatus(sec, id);
    const scoreNum = Number(entry.score || 0);
    const rubric = getRubricItem(scoreNum);

    const numColorClass =
      status === 'complete'
        ? 'text-emerald-700'
        : status === 'needs_comment'
          ? 'text-rose-600'
          : 'text-slate-500';

    const englishHtml = texts.english
      ? escapeHtml(texts.english)
      : '<span class="italic text-slate-400">Chưa có nội dung tiếng Anh</span>';

    const vietnameseHtml = texts.vietnamese
      ? escapeHtml(texts.vietnamese)
      : '<span class="italic text-slate-400">Chưa có bản dịch tiếng Việt</span>';

    return `
      <tr id="eval-row-${itemIdSafe(id)}" class="border-b border-sky-200 hover:bg-sky-50/30 transition">
        <td class="border-r border-sky-200 px-2 py-2.5 text-center align-middle w-14 bg-sky-50/40 select-none">
          <span id="row-num-${itemIdSafe(id)}" class="text-xs font-bold ${numColorClass}">${stt}</span>
        </td>

        <td class="border-r border-sky-200 px-3.5 py-2.5 text-left align-middle w-[26%] bg-sky-50/20 text-sm sm:text-base leading-relaxed text-sky-950 whitespace-pre-wrap">${englishHtml}</td>

        <td class="border-r border-sky-200 px-3.5 py-2.5 text-left align-middle w-[26%] bg-white text-sm sm:text-base leading-relaxed text-sky-950 whitespace-pre-wrap">${vietnameseHtml}</td>

        <td class="border-r border-sky-200 px-2.5 py-2.5 text-center align-middle w-[20%] bg-white">
          <div class="flex items-center justify-center gap-1.5">
            ${SCORE_RUBRIC.map(r => {
              const isActive = scoreNum === r.score;
              return `
                <button
                  id="score-btn-${itemIdSafe(id)}-${r.score}"
                  type="button"
                  title="Điểm ${r.score}: ${escapeAttr(r.level)} — ${escapeAttr(r.meaning)}"
                  aria-label="Mục ${stt} - Điểm ${r.score} (${escapeAttr(r.level)})"
                  aria-pressed="${isActive ? 'true' : 'false'}"
                  onclick="selectScore('${escapeAttr(id)}', ${r.score})"
                  class="w-9 h-9 rounded-lg border text-sm font-bold transition flex items-center justify-center ${
                    isActive ? r.activeClass : r.idleClass
                  }"
                >
                  ${r.score}
                </button>
              `;
            }).join('')}
          </div>
          <div>
            <span id="score-level-label-${itemIdSafe(id)}" class="${
              rubric
                ? `inline-block mt-1.5 px-2 py-0.5 text-[11px] font-semibold rounded-md border ${rubric.badgeClass}`
                : 'inline-block mt-1.5 text-[11px] font-medium text-slate-400'
            }">
              ${rubric ? escapeHtml(rubric.level) : 'Chưa chấm điểm'}
            </span>
          </div>
        </td>

        <td
          id="comment-cell-${itemIdSafe(id)}"
          onclick="focusCellTextarea(this)"
          class="px-3 py-2 text-left align-middle cursor-text transition focus-within:ring-2 focus-within:ring-inset focus-within:ring-sky-400 ${
            status === 'needs_comment' ? 'bg-rose-50/70 ring-2 ring-inset ring-rose-300' : 'bg-white'
          }"
        >
          <div id="comment-required-notice-${itemIdSafe(id)}" class="${status === 'needs_comment' ? '' : 'hidden'} mb-1 text-xs font-semibold text-rose-600">
            * Bắt buộc nhập góp ý (điểm 1–3)
          </div>
          <textarea
            id="comment-input-${itemIdSafe(id)}"
            rows="1"
            aria-label="Góp ý chỉnh sửa mục ${stt}"
            data-bind-eval="${sec}:${escapeAttr(id)}"
            oninput="updateComment('${escapeAttr(id)}', this.value); autoResizeTextarea(this)"
            onblur="flushAutoSaveEvaluations()"
            class="block w-full bg-transparent text-left text-sm sm:text-base leading-relaxed text-slate-800 outline-none resize-none overflow-hidden"
          >${escapeHtml(entry.comment || '')}</textarea>
        </td>
      </tr>
    `;
  }).join('');

  main.innerHTML = `
    <div class="space-y-4">
      <!-- Bảng hướng dẫn thang điểm 1–4 -->
      ${renderRubricGuideCard()}

      <!-- Thanh chọn phần đánh giá (Dịch xuôi / Dịch ngược) & công cụ -->
      <div class="bg-white rounded-2xl p-4 sm:px-5 border border-sky-100 shadow-sm space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <!-- 2 Tab: Phần Dịch xuôi & Phần Dịch ngược -->
          <div class="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onclick="switchSection('forward')"
              class="px-4 py-2 text-sm font-bold rounded-xl border transition flex items-center gap-2 ${
                sec === 'forward'
                  ? 'bg-sky-500 text-white border-sky-600 shadow-sm'
                  : 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100'
              }"
            >
              <span>1. Đánh giá Dịch xuôi</span>
              <span id="tab-count-forward" class="px-2 py-0.5 text-xs rounded-full ${
                sec === 'forward' ? 'bg-white/20 text-white' : 'bg-white text-sky-800 border border-sky-200'
              }">${fwdProg.completed}/${fwdProg.total}</span>
            </button>

            <button
              type="button"
              onclick="switchSection('back')"
              class="px-4 py-2 text-sm font-bold rounded-xl border transition flex items-center gap-2 ${
                sec === 'back'
                  ? 'bg-sky-500 text-white border-sky-600 shadow-sm'
                  : 'bg-sky-50 text-sky-900 border-sky-200 hover:bg-sky-100'
              }"
            >
              <span>2. Đánh giá Dịch ngược</span>
              <span id="tab-count-back" class="px-2 py-0.5 text-xs rounded-full ${
                sec === 'back' ? 'bg-white/20 text-white' : 'bg-white text-sky-800 border border-sky-200'
              }">${backProg.completed}/${backProg.total}</span>
            </button>
          </div>

          <!-- Nút hành động -->
          <div class="flex flex-wrap items-center gap-2">
            <button type="button" onclick="openOriginalPreviewModal()" class="px-3.5 py-2 text-sm font-semibold rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-900 shadow-sm transition">
              Xem bản gốc
            </button>
            <button type="button" onclick="openSubmittedModal()" class="px-3.5 py-2 text-sm font-semibold rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 shadow-sm transition">
              Xem đánh giá đã gửi (${state.mySubmittedEvaluations.length})
            </button>
            <button
              id="btn-submit-evaluation"
              type="button"
              onclick="confirmSubmitEvaluation()"
              title="${isAllDone ? 'Gửi kết quả đánh giá cho Điều phối viên' : 'Cần chấm đủ 24 mục và điền đủ góp ý cho các mục 1–3 điểm trước khi gửi'}"
              class="px-4 py-2 text-sm font-bold rounded-xl shadow-sm transition ${
                isAllDone ? 'bg-emerald-600 hover:bg-emerald-700 text-white' : 'bg-slate-200 hover:bg-slate-300 text-slate-600'
              }"
            >
              ${hasSubmittedThisPart ? `Gửi lại (${secLabel})` : `Gửi đánh giá (${secLabel})`}
            </button>
          </div>
        </div>

        <!-- Dòng trạng thái tiến độ & bộ chọn nguồn bản dịch -->
        <div class="pt-3 border-t border-sky-100 flex flex-wrap items-center justify-between gap-2.5">
          <div class="flex flex-wrap items-center gap-2">
            <span class="text-sm font-bold text-sky-950">${secLabel}:</span>
            <span id="section-progress-badge" class="px-2.5 py-0.5 text-xs sm:text-sm font-bold rounded-full bg-sky-100 text-sky-800 border border-sky-200">
              ${curProg.completed}/${curProg.total} (${curProg.percent}%)
            </span>
            <span id="auto-save-status" class="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
              <span class="w-2 h-2 rounded-full bg-emerald-500"></span>
              <span>Đã tự động lưu</span>
            </span>
            ${renderSectionSubmissionBadge(sec)}
          </div>
          ${sourceSelectorHtml}
        </div>
      </div>

      <!-- Bộ lọc trạng thái đánh giá -->
      <div class="flex flex-wrap items-center gap-2">
        <button type="button" onclick="setFilterMode('ALL')" class="px-3.5 py-1.5 text-sm font-medium rounded-lg transition ${
          state.filterMode === 'ALL'
            ? 'bg-sky-500 text-white shadow-sm'
            : 'bg-white border border-sky-200 text-sky-800 hover:bg-sky-50'
        }">
          Tất cả (<span id="filter-count-all">${curProg.total}</span>)
        </button>
        <button type="button" onclick="setFilterMode('UNFINISHED')" class="px-3.5 py-1.5 text-sm font-medium rounded-lg transition ${
          state.filterMode === 'UNFINISHED'
            ? 'bg-sky-500 text-white shadow-sm'
            : 'bg-white border border-sky-200 text-sky-800 hover:bg-sky-50'
        }">
          Chưa hoàn thành (<span id="filter-count-unfinished">${curProg.unfinished}</span>)
        </button>
        <button type="button" onclick="setFilterMode('NEEDS_COMMENT')" class="px-3.5 py-1.5 text-sm font-medium rounded-lg transition ${
          state.filterMode === 'NEEDS_COMMENT'
            ? 'bg-rose-600 text-white shadow-sm'
            : 'bg-white border border-rose-200 text-rose-700 hover:bg-rose-50'
        }">
          Thiếu góp ý điểm 1–3 (<span id="filter-count-needs-comment">${curProg.needsComment}</span>)
        </button>
      </div>

      <!-- Bảng đánh giá 5 cột chuẩn -->
      ${filteredIds.length === 0 ? `
        <div class="bg-white rounded-2xl p-8 text-center text-base text-slate-500 border border-sky-100">
          Không có mục nào khớp với bộ lọc hiện tại.
        </div>
      ` : `
        <div class="bg-white rounded-2xl border border-sky-200 shadow-sm overflow-hidden">
          <div class="overflow-x-auto">
            <table class="w-full border-collapse table-fixed min-w-[960px]">
              <thead>
                <tr class="bg-sky-100/80 text-sky-950 border-b border-sky-200 text-xs sm:text-sm uppercase tracking-wider font-bold">
                  <th class="border-r border-sky-200 px-2 py-3 text-center align-middle w-14">STT</th>
                  <th class="border-r border-sky-200 px-3.5 py-3 text-left align-middle w-[26%]">TIẾNG ANH</th>
                  <th class="border-r border-sky-200 px-3.5 py-3 text-left align-middle w-[26%]">TIẾNG VIỆT</th>
                  <th class="border-r border-sky-200 px-2.5 py-3 text-center align-middle w-[20%]">MỨC ĐỘ PHÙ HỢP</th>
                  <th class="px-3.5 py-3 text-left align-middle">GÓP Ý CHỈNH SỬA</th>
                </tr>
              </thead>
              <tbody>
                ${rowsHtml}
              </tbody>
            </table>
          </div>
        </div>
      `}
    </div>
  `;

  requestAnimationFrame(() => {
    document.querySelectorAll('#app-content textarea[data-bind-eval]').forEach(autoResizeTextarea);
  });
}

function itemIdSafe(id) {
  return String(id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
}

// ============================================================================
// 10. HỘP THOẠI XEM BẢN GỐC, LỊCH SỬ ĐÁNH GIÁ ĐÃ GỬI & XUẤT EXCEL
// ============================================================================
function openModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.remove('hidden');
  el.classList.add('flex');
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');
}

function openConfirmDialog(title, message, onConfirm) {
  const titleEl = document.getElementById('confirm-title');
  const msgEl = document.getElementById('confirm-message');
  const okBtn = document.getElementById('confirm-ok-btn');
  if (!titleEl || !msgEl || !okBtn) return;
  titleEl.textContent = title;
  msgEl.textContent = message;
  okBtn.onclick = async () => {
    closeModal('confirm-modal');
    if (typeof onConfirm === 'function') await onConfirm();
  };
  openModal('confirm-modal');
}

function buildOriginalSourceHTML() {
  const getSrc = (id) => {
    const it = state.items[id];
    if (!it) return '';
    return escapeHtml(toSentenceCase(stripLeadingNumber(it.source || '')));
  };
  const sections = [
    { secId: 'SEC_1', items: [{ id: 'ITEM_1', num: 1 }, { id: 'ITEM_2', num: 2 }] },
    { secId: 'SEC_2', items: [{ id: 'ITEM_3', num: 3 }, { id: 'ITEM_4', num: 4 }] },
    { secId: 'SEC_3', items: [{ id: 'ITEM_5', num: 5 }, { id: 'ITEM_6', num: 6 }] },
    { secId: 'SEC_4', items: [{ id: 'ITEM_7', num: 7 }, { id: 'ITEM_8', num: 8 }, { id: 'ITEM_9', num: 9 }, { id: 'ITEM_10', num: 10 }] }
  ];

  return `
    <div class="bg-white p-6 sm:p-8 rounded-xl border border-sky-200 shadow-sm max-w-3xl mx-auto text-slate-900 space-y-5">
      <div class="border-b-2 border-sky-800 pb-3">
        <h2 class="text-xl font-bold text-sky-950">${getSrc('TITLE')}</h2>
        <p class="text-xs text-slate-600 mt-1">${getSrc('INST_1')} • ${getSrc('INST_2')} • ${getSrc('INST_3')}</p>
      </div>
      ${sections.map(sec => `
        <div class="space-y-2">
          <div class="bg-sky-50 px-3 py-1.5 font-bold text-xs tracking-wide text-sky-950 rounded">${getSrc(sec.secId)}</div>
          <table class="w-full border-collapse text-xs">
            <thead>
              <tr class="border-b border-slate-300 text-slate-600">
                <th class="text-left py-2 pr-2 font-medium w-1/2">${getSrc('SCALE_PROMPT')}</th>
                <th class="text-center py-2 px-1 w-[10%]">${getSrc('SCALE_1')}</th>
                <th class="text-center py-2 px-1 w-[10%]">${getSrc('SCALE_2')}</th>
                <th class="text-center py-2 px-1 w-[10%]">${getSrc('SCALE_3')}</th>
                <th class="text-center py-2 px-1 w-[10%]">${getSrc('SCALE_4')}</th>
                <th class="text-center py-2 px-1 w-[10%]">${getSrc('SCALE_5')}</th>
              </tr>
            </thead>
            <tbody>
              ${sec.items.map(itObj => `
                <tr class="border-b border-slate-200">
                  <td class="py-2.5 pr-2 font-medium text-slate-800">${itObj.num}. ${stripLeadingNumber(getSrc(itObj.id))}</td>
                  <td class="text-center py-2.5"><span class="inline-block w-4 h-4 border border-slate-500 rounded-sm"></span></td>
                  <td class="text-center py-2.5"><span class="inline-block w-4 h-4 border border-slate-500 rounded-sm"></span></td>
                  <td class="text-center py-2.5"><span class="inline-block w-4 h-4 border border-slate-500 rounded-sm"></span></td>
                  <td class="text-center py-2.5"><span class="inline-block w-4 h-4 border border-slate-500 rounded-sm"></span></td>
                  <td class="text-center py-2.5"><span class="inline-block w-4 h-4 border border-slate-500 rounded-sm"></span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `).join('')}
    </div>
  `;
}

function openOriginalPreviewModal() {
  const body = document.getElementById('original-preview-modal-body');
  if (body) body.innerHTML = buildOriginalSourceHTML();
  openModal('original-preview-modal');
}

function renderSubmittedModalContent() {
  const titleEl = document.getElementById('submitted-preview-modal-title');
  const bodyEl = document.getElementById('submitted-preview-modal-body');
  if (!bodyEl) return;
  if (titleEl) titleEl.textContent = 'Lịch sử đánh giá đã gửi của tôi';

  const list = state.mySubmittedEvaluations;
  if (!list || list.length === 0) {
    bodyEl.innerHTML = `
      <div class="bg-white p-8 rounded-xl border border-sky-200 text-center space-y-2 max-w-2xl mx-auto">
        <div class="text-base font-bold text-sky-950">Đánh giá Hội đồng chuyên gia</div>
        <p class="text-sm text-amber-700">Bạn chưa gửi bản đánh giá nào.</p>
      </div>
    `;
    return;
  }

  const orderedIds = getOrderedItemIds();
  const totalVersions = list.length;

  bodyEl.innerHTML = `
    <div class="space-y-4">
      <div class="text-xs font-semibold text-sky-800">
        Tổng cộng ${totalVersions} bản đánh giá đã gửi (sắp xếp từ mới tới cũ)
      </div>
      ${list.map((sub, vIdx) => {
        const versionNum = totalVersions - vIdx;
        const isLatest = vIdx === 0;
        const displayTime = formatSavedTime(sub.serverTimestamp || sub.submittedAt) || '—';
        const secLabel = sub.evaluationSectionLabel || (sub.roleKey === 'expert_back' ? 'Phần Dịch ngược' : 'Phần Dịch xuôi');
        const senderName = formatFullNameWithDegree(sub.submittedBy || '', sub.submittedByDegree || (state.currentUser && state.currentUser.degree) || '') || sub.submittedByEmail || 'Thành viên Hội đồng';

        const rowsHtml = orderedIds.map((id, idx) => {
          const snapItem = (sub.snapshot && sub.snapshot[id]) || {};
          const scoreNum = Number(snapItem.score || 0);
          const rb = getRubricItem(scoreNum);

          return `
            <tr class="border-b border-sky-100 hover:bg-sky-50/40">
              <td class="py-2.5 px-3 font-bold text-sky-900 text-center align-middle w-14">${idx + 1}</td>
              <td class="py-2.5 px-3 text-slate-700 text-left align-middle w-[26%] whitespace-pre-wrap">${snapItem.english ? escapeHtml(snapItem.english) : '<span class="text-slate-400">—</span>'}</td>
              <td class="py-2.5 px-3 text-sky-950 font-medium text-left align-middle w-[26%] whitespace-pre-wrap">${snapItem.vietnamese ? escapeHtml(snapItem.vietnamese) : '<span class="text-slate-400">—</span>'}</td>
              <td class="py-2.5 px-3 text-center align-middle w-[18%]">
                ${rb
                  ? `<span class="inline-block px-2.5 py-1 rounded-lg border text-xs font-bold ${rb.badgeClass}">${rb.score} — ${escapeHtml(rb.level)}</span>`
                  : '<span class="text-slate-400">—</span>'}
              </td>
              <td class="py-2.5 px-3 text-slate-700 text-left align-middle whitespace-pre-wrap">${snapItem.comment ? escapeHtml(snapItem.comment) : '<span class="text-slate-400">—</span>'}</td>
            </tr>
          `;
        }).join('');

        return `
          <details ${isLatest ? 'open' : ''} class="bg-white rounded-xl border ${isLatest ? 'border-sky-300' : 'border-sky-200'} shadow-sm overflow-hidden">
            <summary class="cursor-pointer list-none px-5 py-3.5 bg-sky-50/70 hover:bg-sky-100/70 flex flex-wrap items-center justify-between gap-2 transition">
              <div class="flex flex-wrap items-center gap-2">
                <span class="px-2.5 py-0.5 rounded-lg text-xs font-bold ${isLatest ? 'bg-sky-500 text-white' : 'bg-sky-100 text-sky-900'}">
                  Bản #${versionNum}${isLatest ? ' • Mới nhất' : ''}
                </span>
                <span class="px-2.5 py-0.5 rounded-lg text-xs font-bold ${sub.roleKey === 'expert_back' ? 'bg-indigo-100 text-indigo-800' : 'bg-teal-100 text-teal-800'}">
                  ${escapeHtml(secLabel)}
                </span>
                <span class="text-sm font-bold text-sky-950">${escapeHtml(senderName)}</span>
                <span class="text-xs text-slate-600">• Lúc: <strong class="text-sky-900">${displayTime}</strong></span>
              </div>
              <div class="flex items-center gap-2 flex-wrap">
                ${typeof sub.averageScore === 'number' ? `<span class="px-2.5 py-0.5 text-xs font-bold rounded-full bg-sky-100 text-sky-900 border border-sky-200">TB: ${sub.averageScore.toFixed(2)}/4</span>` : ''}
                <button type="button" onclick="event.preventDefault(); event.stopPropagation(); downloadSubmittedEvaluationExcel('${escapeAttr(sub.id)}')" class="px-2.5 py-1 text-xs font-semibold rounded-lg border border-sky-300 bg-white hover:bg-sky-50 text-sky-900 transition">
                  Tải Excel
                </button>
              </div>
            </summary>
            <div class="overflow-x-auto border-t border-sky-100">
              <table class="w-full border-collapse text-sm">
                <thead>
                  <tr class="bg-sky-50/50 text-sky-900 border-b border-sky-200 text-xs uppercase tracking-wider">
                    <th class="py-2.5 px-3 text-center align-middle w-14">STT</th>
                    <th class="py-2.5 px-3 text-left align-middle">TIẾNG ANH</th>
                    <th class="py-2.5 px-3 text-left align-middle">TIẾNG VIỆT</th>
                    <th class="py-2.5 px-3 text-center align-middle">MỨC ĐỘ PHÙ HỢP</th>
                    <th class="py-2.5 px-3 text-left align-middle">GÓP Ý CHỈNH SỬA</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>
          </details>
        `;
      }).join('')}
    </div>
  `;
}

function openSubmittedModal() {
  renderSubmittedModalContent();
  openModal('submitted-preview-modal');
}

function loadSheetJS() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (sheetJsPromise) return sheetJsPromise;

  sheetJsPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js';
    script.async = true;
    script.onload = () => {
      if (window.XLSX) resolve(window.XLSX);
      else reject(new Error('Không khởi tạo được thư viện Excel.'));
    };
    script.onerror = () => reject(new Error('Không thể tải thư viện Excel.'));
    document.head.appendChild(script);
  });

  return sheetJsPromise;
}

async function downloadSubmittedEvaluationExcel(versionId) {
  const sub = state.mySubmittedEvaluations.find(x => x.id === versionId);
  if (!sub) {
    showToast('Không tìm thấy bản đánh giá để tải xuống.', 'error');
    return;
  }

  const orderedIds = getOrderedItemIds();
  const sentTime = formatSavedTime(sub.serverTimestamp || sub.submittedAt) || '—';
  const secLabel = sub.evaluationSectionLabel || (sub.roleKey === 'expert_back' ? 'Phần Dịch ngược' : 'Phần Dịch xuôi');
  const senderName = formatFullNameWithDegree(sub.submittedBy || '', sub.submittedByDegree || (state.currentUser && state.currentUser.degree) || '') || sub.submittedByEmail || 'Thành viên Hội đồng';

  const metaRows = [
    ['PHIẾU ĐÁNH GIÁ HỘI ĐỒNG CHUYÊN GIA — BACK-PAQ-10', ''],
    ['Phần đánh giá', secLabel],
    ['Thành viên Hội đồng', `${senderName}${sub.submittedByEmail ? ` (${sub.submittedByEmail})` : ''}`],
    ['Thời gian gửi', sentTime],
    ['Điểm trung bình', typeof sub.averageScore === 'number' ? `${sub.averageScore.toFixed(2)} / 4` : '—']
  ];

  const headerRow = ['STT', 'TIẾNG ANH', 'TIẾNG VIỆT', 'MỨC ĐỘ PHÙ HỢP', 'GÓP Ý CHỈNH SỬA'];
  const dataRows = orderedIds.map((id, idx) => {
    const snapItem = (sub.snapshot && sub.snapshot[id]) || {};
    const scoreNum = Number(snapItem.score || 0);
    const rb = getRubricItem(scoreNum);
    const levelDisplay = rb ? `${rb.score} - ${rb.level}` : '';
    return [
      idx + 1,
      snapItem.english || '',
      snapItem.vietnamese || '',
      levelDisplay,
      snapItem.comment || ''
    ];
  });

  const allRows = [...metaRows, [], headerRow, ...dataRows];
  const safePart = sub.roleKey === 'expert_back' ? 'DichNguoc' : 'DichXuoi';
  const safeName = String(senderName || 'ChuyenGia').replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 24);
  const dateStamp = (sub.submittedAt || new Date().toISOString()).slice(0, 10);
  const filenameBase = `DanhGia_${safePart}_${safeName}_${dateStamp}`;

  try {
    const XLSX = await loadSheetJS();
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet(allRows);
    ws['!cols'] = [{ wch: 8 }, { wch: 42 }, { wch: 42 }, { wch: 22 }, { wch: 36 }];
    XLSX.utils.book_append_sheet(wb, ws, 'DanhGiaHoiDong');
    XLSX.writeFile(wb, `${filenameBase}.xlsx`);
    showToast(`Đã tải xuống tệp Excel (${filenameBase}.xlsx).`, 'success');
  } catch (err) {
    console.warn('Chuyển sang xuất CSV UTF-8 BOM:', err);
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csvLines = allRows.map(row => row.map(esc).join(',')).join('\n');
    const blob = new Blob(['\uFEFF' + csvLines], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filenameBase}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Đã tải xuống tệp bảng tính (${filenameBase}.csv).`, 'success');
  }
}

// ============================================================================
// 11. ĐĂNG KÝ SỰ KIỆN TOÀN CỤC & KHỞI CHẠY
// ============================================================================
Object.assign(window, {
  handleGoogleLogin,
  handleProfileSetupSubmit,
  openProfileEditModal,
  handleProfileEditSubmit,
  handleLogout,
  switchSection,
  setFilterMode,
  toggleGuidePanel,
  changeSourceVersion,
  selectScore,
  updateComment,
  flushAutoSaveEvaluations,
  autoResizeTextarea,
  focusCellTextarea,
  confirmSubmitEvaluation,
  openModal,
  closeModal,
  openOriginalPreviewModal,
  openSubmittedModal,
  downloadSubmittedEvaluationExcel
});

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initExpertAuth);
} else {
  initExpertAuth();
}
