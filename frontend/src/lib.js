// Shared API client, labels and formatting. All times are shown in Asia/Taipei.
const API = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'book-token';

export const session = {
  get: () => sessionStorage.getItem(TOKEN_KEY) || '',
  set: (token) => sessionStorage.setItem(TOKEN_KEY, token),
  clear: () => sessionStorage.removeItem(TOKEN_KEY),
};

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function request(path, { method = 'GET', body, token } = {}) {
  let response;
  try {
    response = await fetch(API + '/api' + path, {
      method,
      headers: {
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(0, 'NETWORK', '暫時無法連線到伺服器，請檢查網路後再試。');
  }
  let json;
  try {
    json = await response.json();
  } catch {
    throw new ApiError(response.status, 'BAD_RESPONSE', '服務尚未連線，請稍後再試。');
  }
  if (!response.ok) throw new ApiError(response.status, json.error_code, json.message || '操作失敗，請重試。');
  return json;
}

export const STATUS = {
  AVAILABLE: { label: '販售中', tone: 'emerald' },
  WAITING: { label: '等待交易', tone: 'amber' },
  SOLD: { label: '已售出', tone: 'zinc' },
  CANCELLED: { label: '已取消', tone: 'zinc' },
  REMOVED: { label: '已移除', tone: 'rose' },
  ACTIVE: { label: '第一順位', tone: 'brand' },
  QUEUED: { label: '候補中', tone: 'sky' },
  COMPLETED: { label: '已成交', tone: 'emerald' },
  EXPIRED: { label: '已逾期', tone: 'rose' },
  SUSPENDED: { label: '已停權', tone: 'rose' },
};

export const CONDITIONS = {
  LIKE_NEW: { label: '近全新', hint: '無明顯筆記' },
  GOOD: { label: '狀況良好', hint: '可正常閱讀、少量筆記' },
  ACCEPTABLE: { label: '可接受', hint: '有使用痕跡但內容完整' },
};

const dateFormat = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false,
});
export const formatDate = (value) => (value ? dateFormat.format(new Date(value)) : '—');
const shortFormat = new Intl.DateTimeFormat('zh-TW', { timeZone: 'Asia/Taipei', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
export const formatShort = (value) => (value ? shortFormat.format(new Date(value)) : '—');
export const formatMoney = (value) => new Intl.NumberFormat('zh-TW').format(value);

export function remaining(expiresAt, now = Date.now()) {
  const ms = new Date(expiresAt).getTime() - now;
  if (ms <= 0) return '已到期，等待系統處理';
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  return h > 0 ? `剩餘 ${h} 小時 ${m} 分` : `剩餘 ${m} 分鐘`;
}

// Client-side checks mirror the API rules so users see Chinese hints before submitting.
export const rules = {
  name: (v) => (!v.trim() ? '請填寫姓名。' : v.trim().length > 50 ? '姓名最多 50 字。' : ''),
  account: (v) => (!v ? '請填寫帳號。' : !/^[A-Za-z0-9_]{3,100}$/.test(v) ? '帳號須為 3–100 個英文字母、數字或底線。' : ''),
  loginPassword: (v) => (!v ? '請填寫密碼。' : ''),
  password: (v) => (!v ? '請填寫密碼。' : v.length < 10 ? '密碼至少 10 字。' : new TextEncoder().encode(v).length > 72 ? '密碼 UTF-8 編碼不可超過 72 bytes。' : ''),
  title: (v) => (!v.trim() ? '請填寫書名。' : v.trim().length > 150 ? '書名最多 150 字。' : ''),
  author: (v) => (!v.trim() ? '請填寫作者。' : v.trim().length > 100 ? '作者最多 100 字。' : ''),
  price: (v) => (!v ? '請填寫售價。' : !/^[1-9][0-9]*$/.test(v) || Number(v) > 2147483647 ? '售價須為正整數新臺幣。' : ''),
  email: (v) => (!v.trim() ? '請填寫聯絡信箱。' : v.length > 254 ? '信箱最多 254 字元。' : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()) ? '請填寫有效的電子信箱。' : ''),
};

export function validate(values, schema) {
  const errors = {};
  for (const [key, rule] of Object.entries(schema)) {
    const message = rule(values[key] ?? '');
    if (message) errors[key] = message;
  }
  return errors;
}

// Deterministic flat cover palette per listing so each book keeps a stable look.
const COVERS = [
  { bg: 'bg-tomato', fg: 'text-paper', accent: 'bg-mustard' },
  { bg: 'bg-cobalt', fg: 'text-paper', accent: 'bg-tomato' },
  { bg: 'bg-mustard', fg: 'text-ink', accent: 'bg-cobalt' },
  { bg: 'bg-mint', fg: 'text-ink', accent: 'bg-tomato' },
  { bg: 'bg-lilac', fg: 'text-ink', accent: 'bg-mustard' },
  { bg: 'bg-ink', fg: 'text-paper', accent: 'bg-mint' },
  { bg: 'bg-paper-2', fg: 'text-ink', accent: 'bg-cobalt' },
];
export const coverFor = (id) => COVERS[Number(id) % COVERS.length];
