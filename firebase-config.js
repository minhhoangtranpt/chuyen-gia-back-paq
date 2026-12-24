export const firebaseConfig = {
  apiKey: "AIzaSyDhlUU3XIV2I2diaaQQ4NQ4MihOAv_Dzek",
  authDomain: "danh-gia-chuyen-gia.firebaseapp.com",
  projectId: "danh-gia-chuyen-gia",
  storageBucket: "danh-gia-chuyen-gia.firebasestorage.app",
  messagingSenderId: "194198943170",
  appId: "1:194198943170:web:200d76936ccc407338125b",
  measurementId: "G-BB8PF7V7RF"
};

export const COORDINATOR_EMAILS = [
  "hoangtran1483@gmail.com",
  "nghiencuukhoahoc.ltv@gmail.com"
];

export const TITLE_OPTIONS = [
  "",
  "CN",
  "ThS",
  "TS",
  "PGS.TS",
  "GS.TS"
];

export const CRITERIA = [
  { key: "semantic", label: "Ngữ nghĩa" },
  { key: "idiomatic", label: "Thành ngữ" },
  { key: "experiential", label: "Trải nghiệm" },
  { key: "conceptual", label: "Khái niệm" }
];

export const SCALE_LABELS = {
  1: "1 - Không phù hợp",
  2: "2 - Cần chỉnh sửa nhiều",
  3: "3 - Phù hợp (chỉnh nhẹ)",
  4: "4 - Rất phù hợp"
};

export function isCoordinatorEmail(email) {
  if (!email) return false;
  return COORDINATOR_EMAILS.includes(String(email).trim().toLowerCase());
}

export function formatDisplayName(profile) {
  if (!profile) return "";
  const full = String(profile.fullName || "").trim();
  const title = String(profile.title || "").trim();
  return title ? `${title}. ${full}` : full;
}

export function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function formatTimeVN(dateObj) {
  if (!dateObj) return "";
  const d = dateObj instanceof Date ? dateObj : (dateObj.toDate ? dateObj.toDate() : new Date(dateObj));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString("vi-VN", { hour12: false });
}

export function formatDateTimeVN(dateObj) {
  if (!dateObj) return "";
  const d = dateObj instanceof Date ? dateObj : (dateObj.toDate ? dateObj.toDate() : new Date(dateObj));
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("vi-VN", { hour12: false });
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
