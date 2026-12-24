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

export const DEGREE_OPTIONS = [
  "",
  "Cử nhân (CN)",
  "Thạc sĩ (ThS)",
  "Tiến sĩ (TS)",
  "Phó Giáo sư (PGS.TS)",
  "Giáo sư (GS.TS)"
];

export const CRITERIA = [
  { key: "semantic", label: "Ngữ nghĩa" },
  { key: "idiomatic", label: "Thành ngữ" },
  { key: "experiential", label: "Trải nghiệm" },
  { key: "conceptual", label: "Khái niệm" }
];

export function isCoordinatorEmail(email) {
  if (!email) return false;
  return COORDINATOR_EMAILS.includes(String(email).trim().toLowerCase());
}

export function normalizeDegreeOption(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  if (DEGREE_OPTIONS.includes(val)) return val;
  const found = DEGREE_OPTIONS.find(opt => opt && opt.includes(`(${val})`));
  return found || "";
}

export function extractDegreeShort(raw) {
  const val = String(raw || "").trim();
  if (!val) return "";
  const match = val.match(/\(([^)]+)\)/);
  return match ? match[1].trim() : val;
}

export function formatDisplayName(profile) {
  if (!profile) return "";
  const full = String(profile.fullName || profile.name || "").trim();
  const shortDeg = extractDegreeShort(profile.degree || profile.title || "");
  if (!full) return shortDeg;
  return shortDeg ? `${shortDeg}. ${full}` : full;
}

export function getProfileSpecialty(profile) {
  return String(profile?.specialty || "").trim();
}

export function getProfileOrg(profile) {
  return String(profile?.org || profile?.workplace || "").trim();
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
