import {
  createHash,
  createHmac,
  randomBytes,
  scryptSync,
  timingSafeEqual,
} from "crypto";
import { mkdir, readFile, writeFile } from "fs/promises";
import path from "path";
import seed from "@/data/db.json";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "./supabase";
import { bankUid, interpretStoredDate, jalaliParts, jalaliToDate, loanRemaining, loanTotals, makeSchedule, normalizeDigits, normalizeLoanSchedule, parseSharePeriod, RECEIPT_MAX_CHARS } from "./bank";

export { RECEIPT_MAX_CHARS };
export type ItemKind = "general" | "haqiqi";

export type Item = {
  id: string;
  title: string;
  note: string;
  done: boolean;
  createdAt: string;
  kind: ItemKind;
};

const KINDS: ItemKind[] = ["general", "haqiqi"];

export function normalizeKind(kind: unknown): ItemKind {
  return KINDS.includes(kind as ItemKind) ? (kind as ItemKind) : "general";
}

export function parseKind(value: string | null): ItemKind | undefined {
  return KINDS.includes(value as ItemKind) ? (value as ItemKind) : undefined;
}

// ---------- فم بانک: مدل داده مطابق docs/BANK_SPEC.md ----------

// جلسه ۵۹ — انواع تراکنش و توابع کمکی به lib/deposit-types.ts (client-safe)
// منتقل شدند؛ از همین‌جا re-export می‌شوند تا مصرف‌کننده‌های قبلی دست‌نخورده بمانند
import { isWithdrawType, normalizeDepositType } from "./deposit-types";
import type { BankDepositType } from "./deposit-types";
export { BANK_DEPOSIT_TYPES, isWithdrawType, normalizeDepositType } from "./deposit-types";
export type { BankDepositType } from "./deposit-types";

/** حساب واریز بانک — ادمین در تنظیمات ثبت می‌کند و اعضا در تب «واریز» می‌بینند */
export type DepositAccount = {
  bankName: string;
  holder: string;
  cardNumber: string;
  sheba: string;
};

/**
 * حساب بانکی عضو برای دریافت مبلغ تسهیلات — بعد از تأیید درخواست، عضو شماره
 * کارت/شبای خود را برای مدیر می‌فرستد (جلسه سی‌وششم).
 */
export type LoanPayoutAccount = {
  holder: string;
  cardNumber: string;
  sheba: string;
  note: string;
  submittedAt: string;
};

/** پیوست واریز وام — عکس (هر فرمت) یا متن (جلسه ۸۲) */
export type BankLoanDepositAttachment =
  | { kind: "image"; data: string; name?: string }
  | { kind: "text"; data: string };

/** رکورد واریز وجه وام — مدیر در استپ «ثبت واریز» ویزارد ثبت وام ثبت می‌کند (جلسه ۸۲) */
export type BankLoanDeposit = {
  /** روز واریز به‌صورت شمسی «۱۴۰۵/۰۹/۰۵» */
  day: string;
  /** پیوست عکس یا متن — اختیاری */
  attachment?: BankLoanDepositAttachment;
  /** یادداشت اختیاری واریز */
  note: string;
  /** زمان ثبت رکورد به‌صورت ISO */
  registeredAt: string;
};

export type BankSettings = {
  amountPerShare: number;
  depositTitles: string[];
  duplicateWarning: boolean;
  depositAccounts: { primary: DepositAccount; alternate: DepositAccount };
  /** حساب‌های اعضا برای واریز تسهیلات — کلید = شناسه درخواست تسهیلات (جلسه ۳۶) */
  loanPayoutAccounts: Record<string, LoanPayoutAccount>;
  /** آخرین زمان بازدید هر عضو از زنگوله اعلان‌هایش — کلید = شناسه کاربر (جلسه ۳۷) */
  memberNotifCursors: Record<string, string>;
  /** پیام‌رسان دوطرفه مدیر ↔ اعضا (جلسه ۴۹) */
  messages: BankMessages;
  /** سوابق دستی هر عضو — کلید = شناسه عضو (جلسه ۷۹) */
  memberHistory: Record<string, BankMemberHistoryEntry[]>;
  /** رکورد واریز هر وام — کلید = شناسه وام؛ در jsonb تنظیمات بدون مایگریشن (جلسه ۸۲) */
  loanDeposits: Record<string, BankLoanDeposit>;
  /**
   * جلسهٔ ۸۴ — وضعیت درخواست ثبت‌نام هر کاربر صفحهٔ عمومی؛ کلید = شناسه کاربر.
   * در همان jsonb تنظیمات پک می‌شود (REGISTRATIONS_MARKER) چون ستون‌های جدول
   * users در Supabase ثابت‌اند و مایگریشن با کلاینت anon-key ممکن نیست.
   */
  registrationRequests: Record<string, RegistrationRequestState>;
  /**
   * جلسهٔ ۸۶ — متن‌های اختیاری که ادمین از کارت «متن‌های خانه و خدمات» در
   * خانهٔ پنل مدیریت می‌نویسد: تبریکی/اعلان روی خانهٔ عضو (پوستهٔ موبایل) و
   * متن بالای صفحهٔ خدمات. خالی = نمایش داده نمی‌شود.
   */
  homeNotice?: string;
  servicesNotice?: string;
  /**
   * جلسهٔ ۱۰۰ — فلگ‌های هر عضو؛ کلید = شناسهٔ عضو. فعلاً فقط shareDueExempt
   * (معاف از قاعدهٔ «مبلغ ثابت ماهانهٔ سهام» — درخواست کاربر: «بجز عضو خاطره
   * بقیه مبالغ واریزیشون باید عدد ثابتی باشد»). در همان jsonb تنظیمات پک می‌شود
   * چون ستون‌های جدول bank_members ثابت‌اند و مایگریشن با anon-key ممکن نیست
   * (الگوی جلسهٔ ۱۹/۹۳). در readDb روی خود شیء عضو تزریق می‌شود تا همهٔ
   * فراخوان‌های memberShareDue بدون تغییر امضا از آن استفاده کنند.
   */
  memberFlags: Record<string, BankMemberFlags>;
  /**
   * جلسهٔ ۱۱۲ — اعلان‌های رویدادی هر عضو؛ منبع اعلان سیستم اندروید (APK) و بخش
   * «اعلان‌های بانک» پنل زنگوله. وقتی مدیر بدون گذر از درخواستِ عضو، مستقیم وام
   * یا پرداخت سهام او را ثبت می‌کند، اینجا یک رکورد اضافه می‌شود تا عضو از طریق
   * اعلان صفحهٔ اصلی گوشی باخبر شود. در همان jsonb تنظیمات پک می‌شود (الگوی
   * جلسهٔ ۴۹/۱۰۰؛ بدون مایگریشن، هم روی فایل و هم روی Supabase) و اختیاری است
   * تا بکاپ‌های قدیمی نشکنند.
   */
  memberEvents?: BankMemberEvent[];
};

/** فلگ‌های یک عضو — جلسهٔ ۱۰۰ */
export type BankMemberFlags = {
  /** معاف از قاعدهٔ مبلغ ثابت ماهانهٔ سهام — تعهدی برایش حساب نمی‌شود */
  shareDueExempt?: boolean;
};

/** اعلان رویدادی برای کاربرِ عضو — جلسهٔ ۱۱۲ */
export type BankMemberEvent = {
  id: string;
  /** شناسهٔ کاربر گیرنده (جدول users، نه عضو بانک) */
  userId: string;
  kind: "loan" | "share" | "installment" | "notice";
  /** عنوان کوتاه — متن اعلان سیستم اندروید و تیتر ردیف زنگوله */
  title: string;
  /** توضیح یک‌خطی */
  body: string;
  /** لحظهٔ ثبت به ISO */
  at: string;
};

/** پیام مدیر به اعضا — «همه اعضا» یا گیرنده‌های مشخص (شناسه کاربر) */
export type AdminMessage = {
  id: string;
  text: string;
  createdAt: string;
  /** "all" = همهٔ اعضا؛ وگرنه فهرست شناسهٔ کاربرهای گیرنده */
  recipients: "all" | string[];
  /** زمان بازدید هر گیرنده — کلید = شناسهٔ کاربر */
  readBy: Record<string, string>;
};

/** پیام عضو به مدیر */
export type MemberMessage = {
  id: string;
  userId: string;
  username: string;
  fullName: string;
  text: string;
  createdAt: string;
  /** خوانده‌شده توسط مدیر */
  read: boolean;
};

export type BankMessages = {
  /** پیام‌هایی که مدیر به اعضا فرستاده */
  fromAdmin: AdminMessage[];
  /** پیام‌هایی که اعضا به مدیر فرستاده‌اند */
  fromMembers: MemberMessage[];
};

export type BankMember = {
  id: string;
  name: string;
  shares: number;
  phone: string;
  gender: "male" | "female";
  note: string;
  totalDeposited: number;
  settled: boolean;
  settledAt: string | null;
  settlementClaim: number | null;
  settlementDebt: number | null;
  settlementNet: number | null;
  createdAt: string;
  /**
   * جلسهٔ ۱۰۰ — معاف از قاعدهٔ «مبلغ ثابت ماهانهٔ سهام»؛ فیلد موقت است و
   * ستون دیتابیس ندارد: از settings.memberFlags در normalizeBank روی شیء عضو
   * تزریق می‌شود و memberToRow آن را نادیده می‌گیرد.
   */
  shareDueExempt?: boolean;
};

export type BankDeposit = {
  id: string;
  memberId: string | null;
  memberName: string;
  type: BankDepositType;
  title: string;
  amount: number;
  periodKey: string;
  createdAt: string;
};

export type BankLoanInstallment = {
  id: string;
  number: number;
  amount: number;
  dueAt: string;
};

export type BankLoanPayment = {
  id: string;
  amount: number;
  paidAt: string;
  note: string;
  /** عکس رسید به‌صورت data URL — اختیاری (جلسه ۷۹: پرداخت مدیر و پرداخت تأییدشدهٔ عضو) */
  receipt?: string;
  /** متن رسید — اختیاری (جلسه ۸۲: پیوست تصویر یا متن روی هر پرداخت) */
  receiptText?: string;
};

/** یک رکورد سوابق دستی عضو — مدیر ثبت می‌کند (جلسه ۷۹) */
export type BankMemberHistoryEntry = {
  id: string;
  /** تاریخ رخداد به‌صورت شمسی «۱۴۰۵/۰۹/۰۵» یا ISO — نمایش با faDate */
  at: string;
  /** دستهٔ رخداد: سهام، وام، تسویه یا سایر */
  category: "share" | "loan" | "settlement" | "other";
  title: string;
  /** مبلغ اختیاری (تومان) — برای رخدادهای بی‌مبلغ null */
  amount: number | null;
  note: string;
  createdAt: string;
};

export type BankLoan = {
  id: string;
  memberId: string;
  memberName: string;
  principal: number;
  interestMode: "beginning" | "end";
  interestAmount: number;
  totalAmount: number;
  disbursedAmount: number;
  installmentCount: number;
  schedule: BankLoanInstallment[];
  payments: BankLoanPayment[];
  status: "active" | "paid" | "cancelled";
  note: string;
  createdAt: string;
};

export type BankAudit = {
  id: string;
  at: string;
  action: string;
  kind: string;
  recordId: string;
  detail: string;
};

export type BankDatabase = {
  settings: BankSettings;
  members: BankMember[];
  deposits: BankDeposit[];
  loans: BankLoan[];
  auditLog: BankAudit[];
};

export const DEFAULT_BANK: BankDatabase = {
  settings: {
    amountPerShare: 500000,
    depositTitles: ["واریز سهام بانک", "سود بانک", "واریز متفرقه"],
    duplicateWarning: true,
    depositAccounts: {
      primary: { bankName: "", holder: "", cardNumber: "", sheba: "" },
      alternate: { bankName: "", holder: "", cardNumber: "", sheba: "" },
    },
    loanPayoutAccounts: {},
    memberNotifCursors: {},
    messages: { fromAdmin: [], fromMembers: [] },
    memberHistory: {},
    loanDeposits: {},
    registrationRequests: {},
    memberFlags: {},
  },
  members: [],
  deposits: [],
  loans: [],
  auditLog: [],
};

/** پاک‌سازی یک حساب واریز — همه فیلدها متن اختیاری با سقف طول */
function normalizeDepositAccount(value: unknown): DepositAccount {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const text = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  return {
    bankName: text(raw.bankName, 60),
    holder: text(raw.holder, 60),
    cardNumber: text(raw.cardNumber, 24),
    sheba: text(raw.sheba, 26),
  };
}

/** پاک‌سازی جفت حساب اصلی/جایگزین */
function normalizeDepositAccounts(value: unknown): {
  primary: DepositAccount;
  alternate: DepositAccount;
} {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    primary: normalizeDepositAccount(raw.primary),
    alternate: normalizeDepositAccount(raw.alternate),
  };
}

/** پاک‌سازی پیام‌های دوطرفه — فیلدهای نامعتبر نادیده گرفته می‌شوند (جلسه ۴۹) */
function normalizeBankMessages(value: unknown): BankMessages {
  const raw = value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
  const fromAdmin: AdminMessage[] = [];
  if (Array.isArray(raw.fromAdmin)) {
    for (const m of raw.fromAdmin) {
      if (!m || typeof m !== "object") continue;
      const msg = m as Record<string, unknown>;
      const text = typeof msg.text === "string" ? msg.text : "";
      if (!text) continue;
      const recipients =
        msg.recipients === "all" || Array.isArray(msg.recipients)
          ? msg.recipients
          : "all";
      fromAdmin.push({
        id: typeof msg.id === "string" ? msg.id : "",
        text,
        createdAt: typeof msg.createdAt === "string" ? msg.createdAt : "",
        recipients,
        readBy:
          msg.readBy && typeof msg.readBy === "object" && !Array.isArray(msg.readBy)
            ? (msg.readBy as Record<string, string>)
            : {},
      });
    }
  }
  const fromMembers: MemberMessage[] = [];
  if (Array.isArray(raw.fromMembers)) {
    for (const m of raw.fromMembers) {
      if (!m || typeof m !== "object") continue;
      const msg = m as Record<string, unknown>;
      const text = typeof msg.text === "string" ? msg.text : "";
      if (!text) continue;
      fromMembers.push({
        id: typeof msg.id === "string" ? msg.id : "",
        userId: typeof msg.userId === "string" ? msg.userId : "",
        username: typeof msg.username === "string" ? msg.username : "",
        fullName: typeof msg.fullName === "string" ? msg.fullName : "",
        text,
        createdAt: typeof msg.createdAt === "string" ? msg.createdAt : "",
        read: msg.read === true,
      });
    }
  }
  return { fromAdmin, fromMembers };
}

function normalizeBank(bank: Partial<BankDatabase> | undefined): BankDatabase {
  const settings =
    bank && bank.settings && typeof bank.settings === "object"
      ? { ...DEFAULT_BANK.settings, ...bank.settings }
      : { ...DEFAULT_BANK.settings };
  settings.depositAccounts = normalizeDepositAccounts(settings.depositAccounts);
  settings.messages = normalizeBankMessages(settings.messages);
  settings.memberFlags = normalizeMemberFlags(settings.memberFlags);
  // جلسهٔ ۱۰۰ — فلگ معافیت از پرداخت ثابت روی شیء عضو تزریق می‌شود (ستون
  // دیتابیس ندارد؛ منبع اصلی settings.memberFlags است) تا همهٔ فراخوان‌های
  // memberShareDue در سرور و کلاینت بدون تغییر امضا از آن استفاده کنند.
  const members = (bank && Array.isArray(bank.members) ? bank.members : []).map(
    (m) =>
      m && m.id && settings.memberFlags[m.id]?.shareDueExempt === true
        ? { ...m, shareDueExempt: true }
        : m,
  );
  return {
    settings,
    members,
    deposits: bank && Array.isArray(bank.deposits) ? bank.deposits : [],
    loans: bank && Array.isArray(bank.loans) ? bank.loans : [],
    auditLog: bank && Array.isArray(bank.auditLog) ? bank.auditLog : [],
  };
}

type Database = {
  items: Item[];
  bank: BankDatabase;
  users: User[];
  sessions: Session[];
  paymentRequests: PaymentRequest[];
  loanRequests: LoanRequest[];
};

const SOURCE_FILE = path.join(process.cwd(), "data", "db.json");
const DATA_FILE = process.env.VERCEL
  ? path.join("/tmp", "mostafa-app-db.json")
  : SOURCE_FILE;

// ---------- ذخیره‌سازی دائمی در Supabase (PostgreSQL) — جایگزین KV و فایل JSON ----------
// قبل از این تغییر، داده روی Vercel در /tmp (به‌ازای هر instance جدا) نگه‌داری
// می‌شد و با سرد شدن سرور/Redeploy پاک می‌شد. حالا کل داده در ۹ جدول Supabase
// ذخیره می‌شود (schema در supabase/migrations/) و بعد از Redeploy یا سرد شدن
// سرور هم می‌ماند. طبق مأموریت فقط از دو متغیر NEXT_PUBLIC_SUPABASE_URL و
// NEXT_PUBLIC_SUPABASE_ANON_KEY استفاده می‌شود (بدون Secret Key، بدون RLS).
// الگوی کد دست‌نخورده مانده است: هر عملیات readDb → تغییر شیء → writeDb؛ فقط
// backend همین دو تابع عوض شده است. متغیرها نباشند (اجرای محلی بدون دیتابیس)
// مثل قبل از فایل data/db.json استفاده می‌شود.
//
// حفظ ترتیب آرایه‌ها: ترتیب رکوردهای مدل (مثلاً جدیدترین آیتم اول) باید بعد از
// خواندن دقیقاً همان باشد؛ برای این کار هر ردیف ستون ord دارد. جدول‌های
// «جدیدترین اول» (همه به‌جز users) با ORDER BY ord DESC خوانده می‌شوند و ord =
// -رتبه در آرایه ذخیره می‌شود؛ users (که append می‌شود) با ORDER BY ord ASC.
// ردیف‌های جدید مقدار میانی بین همسایه‌هایشان می‌گیرند تا افزودن به اول/وسط هم
// بدون بازنویسی بقیه ردیف‌ها درست کار کند. ردیف تغییرنکرده دوباره ارسال نمی‌شود
// (مهم برای رسیدهای بزرگ درخواست‌های پرداخت).

type Row = Record<string, unknown>;

/** شکل ردیف هر جدول + نگاشت دوطرفه به مدل داده */
type TableSpec = {
  name: string;
  order: "asc" | "desc";
  /** جدول بدون ستون ord (مثل bank_settings) — ردیفش هرگز ord نمی‌گیرد */
  noOrd?: boolean;
  pick: (db: Database) => unknown[];
  toRow: (entity: unknown) => Row;
};

function str(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value == null) return fallback;
  return String(value);
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function bool(value: unknown): boolean {
  return value === true;
}

function itemToRow(i: Item): Row {
  return {
    id: i.id,
    kind: i.kind,
    title: i.title,
    note: i.note,
    done: i.done === true,
    created_at: i.createdAt,
  };
}

function itemFromRow(r: Row): Item {
  return {
    id: str(r.id),
    kind: normalizeKind(r.kind),
    title: str(r.title),
    note: str(r.note),
    done: bool(r.done),
    createdAt: str(r.created_at),
  };
}

function userToRow(u: User): Row {
  return {
    id: u.id,
    username: u.username,
    password_hash: u.passwordHash,
    salt: u.salt,
    role: u.role,
    full_name: u.fullName,
    phone: u.phone,
    member_id: u.memberId ?? null,
    active: u.active !== false,
    password_login_enabled: u.passwordLoginEnabled !== false,
    created_at: u.createdAt,
    updated_at: u.updatedAt,
  };
}

function userFromRow(r: Row): User {
  return {
    id: str(r.id),
    username: str(r.username),
    passwordHash: str(r.password_hash),
    salt: str(r.salt),
    role: r.role === "admin" ? "admin" : "member",
    fullName: str(r.full_name),
    phone: str(r.phone),
    memberId: r.member_id == null ? null : str(r.member_id),
    active: r.active !== false,
    passwordLoginEnabled: r.password_login_enabled !== false,
    createdAt: str(r.created_at),
    updatedAt: str(r.updated_at),
  };
}

/**
 * حساب‌های واریز (اصلی/جایگزین) در همان ستون jsonb «deposit_titles» جدول
 * bank_settings پک می‌شوند — به شکل یک عنصر JSON نشانه‌دار کنار عنوان‌ها.
 * دلیل: ستون ثابت جدول است و با کلاینت anon-key نمی‌توان migration اجرا کرد؛
 * با این روش بدون DDL روی Supabase هم پایدار است. (جلسه بیست‌ودوم)
 */
const ACCOUNTS_MARKER = "__deposit_accounts_v1";
/** نشانهٔ حساب‌های اعضا برای واریز تسهیلات — در همان ستون jsonb (جلسه سی‌وششم) */
const PAYOUTS_MARKER = "__loan_payouts_v1";
/** نشانهٔ نشانگر زنگوله اعلان‌های اعضا — در همان ستون jsonb (جلسه سی‌وهفتم) */
const MEMBER_NOTIF_MARKER = "__member_notif_v1";
/** نشانهٔ پیام‌های دوطرفهٔ مدیر و اعضا — در همان ستون jsonb (جلسه ۴۹) */
const MESSAGES_MARKER = "__messages_v1";
/** سوابق دستی اعضا — در همان ستون jsonb تنظیمات پک می‌شود (جلسه ۷۹) */
const MEMBER_HISTORY_MARKER = "__member_history_v1";

/** رکوردهای واریز وام‌ها — همان الگوی jsonb تنظیمات (جلسه ۸۲) */
const LOAN_DEPOSITS_MARKER = "__loan_deposits_v1";
/** وضعیت درخواست ثبت‌نام کاربرها — همان الگوی jsonb تنظیمات (جلسه ۸۴) */
const REGISTRATIONS_MARKER = "__registrations_v1";
/** فلگ‌های اعضا (معافیت از پرداخت ثابت و…) — همان الگوی jsonb تنظیمات (جلسهٔ ۱۰۰) */
const MEMBER_FLAGS_MARKER = "__member_flags_v1";

function packSettingsRow(s: BankSettings): Row {
  return {
    id: 1,
    amount_per_share: num(s.amountPerShare),
    deposit_titles: [
      ...(Array.isArray(s.depositTitles) ? s.depositTitles : []),
      { [ACCOUNTS_MARKER]: s.depositAccounts },
      { [PAYOUTS_MARKER]: s.loanPayoutAccounts ?? {} },
      { [MEMBER_NOTIF_MARKER]: s.memberNotifCursors ?? {} },
      { [MESSAGES_MARKER]: s.messages ?? { fromAdmin: [], fromMembers: [] } },
      { [MEMBER_HISTORY_MARKER]: s.memberHistory ?? {} },
      { [LOAN_DEPOSITS_MARKER]: s.loanDeposits ?? {} },
      { [REGISTRATIONS_MARKER]: s.registrationRequests ?? {} },
      { [MEMBER_FLAGS_MARKER]: s.memberFlags ?? {} },
    ],
    duplicate_warning: s.duplicateWarning === true,
  };
}

/** نرمال‌سازی وضعیت درخواست ثبت‌نام یک کاربر از jsonb (جلسه ۸۴) */
function normalizeRegistrationStates(value: unknown): Record<string, RegistrationRequestState> {
  const out: Record<string, RegistrationRequestState> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const p = raw as Record<string, unknown>;
    const status =
      p.status === "pending" || p.status === "rejected" ? p.status : "approved";
    out[key] = {
      status,
      reviewedAt: typeof p.reviewedAt === "string" ? p.reviewedAt : null,
      gender: p.gender === "female" ? "female" : p.gender === "male" ? "male" : undefined,
    };
  }
  return out;
}

/** نرمال‌سازی یک ردیف حساب واریز تسهیلات از jsonb */
function normalizeLoanPayout(value: unknown): LoanPayoutAccount | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const p = value as Record<string, unknown>;
  const text = (v: unknown) => (typeof v === "string" ? v : "");
  return {
    holder: text(p.holder),
    cardNumber: text(p.cardNumber),
    sheba: text(p.sheba),
    note: text(p.note),
    submittedAt: text(p.submittedAt),
  };
}

function normalizeLoanPayouts(value: unknown): Record<string, LoanPayoutAccount> {
  const out: Record<string, LoanPayoutAccount> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeLoanPayout(raw);
    if (normalized) out[key] = normalized;
  }
  return out;
}

/** نرمال‌سازی نشانگر زنگوله اعضا — { شناسه کاربر: زمان ISO آخرین بازدید } */
function normalizeMemberNotifCursors(value: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (typeof raw === "string" && raw) out[key] = raw;
  }
  return out;
}

/** نرمال‌سازی یک رکورد سوابق عضو از jsonb (جلسه ۷۹) */
function normalizeMemberHistoryEntry(value: unknown): BankMemberHistoryEntry | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const p = value as Record<string, unknown>;
  const text = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  const id = text(p.id, 64);
  if (!id) return null;
  const category =
    p.category === "loan" || p.category === "settlement" || p.category === "other"
      ? p.category
      : "share";
  const amount =
    typeof p.amount === "number" && Number.isFinite(p.amount) ? p.amount : null;
  return {
    id,
    at: text(p.at, 40) || text(p.createdAt, 40),
    category,
    title: text(p.title, 120),
    amount,
    note: text(p.note, 500),
    createdAt: text(p.createdAt, 40) || new Date().toISOString(),
  };
}

/** نرمال‌سازی سوابق همه اعضا — { شناسه عضو: رکوردها } */
function normalizeMemberHistory(value: unknown): Record<string, BankMemberHistoryEntry[]> {
  const out: Record<string, BankMemberHistoryEntry[]> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!Array.isArray(raw)) continue;
    const entries = raw
      .map((e) => normalizeMemberHistoryEntry(e))
      .filter((e): e is BankMemberHistoryEntry => e !== null);
    out[key] = entries;
  }
  return out;
}

/** نرمال‌سازی یک رکورد واریز وام — روز شمسی معتبر، پیوست عکس (image/*) یا متن (جلسه ۸۲) */
function normalizeLoanDeposit(value: unknown): BankLoanDeposit | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const p = value as Record<string, unknown>;
  const text = (v: unknown, max: number) =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  const day = text(p.day, 40);
  if (!day || !jalaliToDate(day)) return null;
  const note = text(p.note, 500);
  const registeredAt = text(p.registeredAt, 40) || new Date().toISOString();
  const rawAtt = p.attachment;
  let attachment: BankLoanDepositAttachment | undefined;
  if (rawAtt && typeof rawAtt === "object" && !Array.isArray(rawAtt)) {
    const a = rawAtt as Record<string, unknown>;
    if (a.kind === "image" && typeof a.data === "string" && a.data.startsWith("data:image/")) {
      if (a.data.length > RECEIPT_MAX_CHARS) return null;
      attachment = { kind: "image", data: a.data, name: text(a.name, 120) || undefined };
    } else if (a.kind === "text" && typeof a.data === "string" && a.data.trim()) {
      attachment = { kind: "text", data: a.data.trim().slice(0, 4000) };
    }
  }
  return { day, attachment, note, registeredAt };
}

/** نرمال‌سازی رکوردهای واریز همه وام‌ها — { شناسه وام: رکورد واریز } */
function normalizeLoanDeposits(value: unknown): Record<string, BankLoanDeposit> {
  const out: Record<string, BankLoanDeposit> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const normalized = normalizeLoanDeposit(raw);
    if (normalized) out[key] = normalized;
  }
  return out;
}

/** نرمال‌سازی فلگ‌های اعضا — فقط فلگ شناخته‌شدهٔ shareDueExempt با مقدار true نگه داشته می‌شود (جلسهٔ ۱۰۰) */
function normalizeMemberFlags(value: unknown): Record<string, BankMemberFlags> {
  const out: Record<string, BankMemberFlags> = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!key.trim()) continue;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const p = raw as Record<string, unknown>;
    if (p.shareDueExempt === true) out[key] = { shareDueExempt: true };
  }
  return out;
}

function unpackSettingsRow(r: Row): BankSettings {
  const rawTitles = Array.isArray(r.deposit_titles) ? r.deposit_titles : [];
  const titles: string[] = [];
  let accounts: { primary: DepositAccount; alternate: DepositAccount } = {
    primary: { bankName: "", holder: "", cardNumber: "", sheba: "" },
    alternate: { bankName: "", holder: "", cardNumber: "", sheba: "" },
  };
  let payouts: Record<string, LoanPayoutAccount> = {};
  let memberNotifCursors: Record<string, string> = {};
  let messages: BankMessages = { fromAdmin: [], fromMembers: [] };
  let memberHistory: Record<string, BankMemberHistoryEntry[]> = {};
  let loanDeposits: Record<string, BankLoanDeposit> = {};
  let registrationRequests: Record<string, RegistrationRequestState> = {};
  let memberFlags: Record<string, BankMemberFlags> = {};
  for (const el of rawTitles) {
    if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      ACCOUNTS_MARKER in (el as Record<string, unknown>)
    ) {
      accounts = normalizeDepositAccounts(
        (el as Record<string, unknown>)[ACCOUNTS_MARKER],
      );
    } else if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      PAYOUTS_MARKER in (el as Record<string, unknown>)
    ) {
      payouts = normalizeLoanPayouts((el as Record<string, unknown>)[PAYOUTS_MARKER]);
    } else if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      MEMBER_NOTIF_MARKER in (el as Record<string, unknown>)
    ) {
      memberNotifCursors = normalizeMemberNotifCursors(
        (el as Record<string, unknown>)[MEMBER_NOTIF_MARKER],
      );
    } else if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      MESSAGES_MARKER in (el as Record<string, unknown>)
    ) {
      messages = normalizeBankMessages(
        (el as Record<string, unknown>)[MESSAGES_MARKER],
      );
    } else if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      MEMBER_HISTORY_MARKER in (el as Record<string, unknown>)
    ) {
      memberHistory = normalizeMemberHistory(
        (el as Record<string, unknown>)[MEMBER_HISTORY_MARKER],
      );
    } else if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      LOAN_DEPOSITS_MARKER in (el as Record<string, unknown>)
    ) {
      loanDeposits = normalizeLoanDeposits(
        (el as Record<string, unknown>)[LOAN_DEPOSITS_MARKER],
      );
    } else if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      REGISTRATIONS_MARKER in (el as Record<string, unknown>)
    ) {
      registrationRequests = normalizeRegistrationStates(
        (el as Record<string, unknown>)[REGISTRATIONS_MARKER],
      );
    } else if (
      el &&
      typeof el === "object" &&
      !Array.isArray(el) &&
      MEMBER_FLAGS_MARKER in (el as Record<string, unknown>)
    ) {
      memberFlags = normalizeMemberFlags(
        (el as Record<string, unknown>)[MEMBER_FLAGS_MARKER],
      );
    } else if (typeof el === "string" && el.trim().length > 0) {
      titles.push(el);
    }
  }
  return {
    amountPerShare: num(r.amount_per_share),
    depositTitles: titles,
    duplicateWarning: bool(r.duplicate_warning),
    depositAccounts: accounts,
    loanPayoutAccounts: payouts,
    memberNotifCursors,
    messages,
    memberHistory,
    loanDeposits,
    registrationRequests,
    memberFlags,
  };
}

function settingsToRow(s: BankSettings): Row {
  return packSettingsRow(s);
}

function settingsFromRow(r: Row): BankSettings {
  return unpackSettingsRow(r);
}

function memberToRow(m: BankMember): Row {
  return {
    id: m.id,
    name: m.name,
    shares: num(m.shares),
    phone: m.phone,
    gender: m.gender === "female" ? "female" : "male",
    note: m.note,
    total_deposited: num(m.totalDeposited),
    settled: m.settled === true,
    settled_at: m.settledAt ?? null,
    settlement_claim: m.settlementClaim ?? null,
    settlement_debt: m.settlementDebt ?? null,
    settlement_net: m.settlementNet ?? null,
    created_at: m.createdAt,
  };
}

function memberFromRow(r: Row): BankMember {
  return {
    id: str(r.id),
    name: str(r.name),
    shares: num(r.shares),
    phone: str(r.phone),
    gender: r.gender === "female" ? "female" : "male",
    note: str(r.note),
    totalDeposited: num(r.total_deposited),
    settled: bool(r.settled),
    settledAt: r.settled_at == null ? null : str(r.settled_at),
    settlementClaim: r.settlement_claim == null ? null : num(r.settlement_claim),
    settlementDebt: r.settlement_debt == null ? null : num(r.settlement_debt),
    settlementNet: r.settlement_net == null ? null : num(r.settlement_net),
    createdAt: str(r.created_at),
  };
}

function depositToRow(d: BankDeposit): Row {
  return {
    id: d.id,
    member_id: d.memberId ?? null,
    member_name: d.memberName,
    type: d.type,
    title: d.title,
    amount: num(d.amount),
    period_key: d.periodKey,
    created_at: d.createdAt,
  };
}

function depositFromRow(r: Row): BankDeposit {
  return {
    id: str(r.id),
    memberId: r.member_id == null ? null : str(r.member_id),
    memberName: str(r.member_name),
    type: normalizeDepositType(r.type) ?? "share",
    title: str(r.title),
    amount: num(r.amount),
    periodKey: str(r.period_key),
    createdAt: str(r.created_at),
  };
}

function loanToRow(l: BankLoan): Row {
  return {
    id: l.id,
    member_id: l.memberId,
    member_name: l.memberName,
    principal: num(l.principal),
    interest_mode: l.interestMode === "end" ? "end" : "beginning",
    interest_amount: num(l.interestAmount),
    total_amount: num(l.totalAmount),
    disbursed_amount: num(l.disbursedAmount),
    installment_count: Math.round(num(l.installmentCount)),
    schedule: Array.isArray(l.schedule) ? l.schedule : [],
    payments: Array.isArray(l.payments) ? l.payments : [],
    status: l.status === "paid" || l.status === "cancelled" ? l.status : "active",
    note: l.note,
    created_at: l.createdAt,
  };
}

function loanFromRow(r: Row): BankLoan {
  return {
    id: str(r.id),
    memberId: str(r.member_id),
    memberName: str(r.member_name),
    principal: num(r.principal),
    interestMode: r.interest_mode === "end" ? "end" : "beginning",
    interestAmount: num(r.interest_amount),
    totalAmount: num(r.total_amount),
    disbursedAmount: num(r.disbursed_amount),
    installmentCount: Math.round(num(r.installment_count)),
    schedule: Array.isArray(r.schedule) ? (r.schedule as BankLoanInstallment[]) : [],
    payments: Array.isArray(r.payments) ? (r.payments as BankLoanPayment[]) : [],
    status: r.status === "paid" || r.status === "cancelled" ? r.status : "active",
    note: str(r.note),
    createdAt: str(r.created_at),
  };
}

function auditToRow(a: BankAudit): Row {
  return {
    id: a.id,
    at: a.at,
    action: a.action,
    kind: a.kind,
    record_id: a.recordId,
    detail: a.detail,
  };
}

function auditFromRow(r: Row): BankAudit {
  return {
    id: str(r.id),
    at: str(r.at),
    action: str(r.action),
    kind: str(r.kind),
    recordId: str(r.record_id),
    detail: str(r.detail),
  };
}

function paymentRequestToRow(p: PaymentRequest): Row {
  return {
    id: p.id,
    kind: p.kind === "installment" ? "installment" : "share",
    member_id: p.memberId,
    user_id: p.userId,
    username: p.username,
    amount: num(p.amount),
    receipt: p.receipt,
    note: p.note,
    status: p.status,
    loan_id: p.loanId ?? null,
    installment_number: p.installmentNumber == null ? null : Math.round(num(p.installmentNumber)),
    created_at: p.createdAt,
    reviewed_at: p.reviewedAt ?? null,
    review_note: p.reviewNote ?? null,
  };
}

function paymentRequestFromRow(r: Row): PaymentRequest {
  return {
    id: str(r.id),
    kind: r.kind === "installment" ? "installment" : "share",
    memberId: str(r.member_id),
    userId: str(r.user_id),
    username: str(r.username),
    amount: num(r.amount),
    receipt: str(r.receipt),
    note: str(r.note),
    status: r.status === "approved" ? "approved" : r.status === "rejected" ? "rejected" : "pending",
    loanId: r.loan_id == null ? undefined : str(r.loan_id),
    installmentNumber: r.installment_number == null ? undefined : Math.round(num(r.installment_number)),
    createdAt: str(r.created_at),
    reviewedAt: r.reviewed_at == null ? undefined : str(r.reviewed_at),
    reviewNote: r.review_note == null ? undefined : str(r.review_note),
  };
}

function loanRequestToRow(q: LoanRequest): Row {
  return {
    id: q.id,
    member_id: q.memberId,
    user_id: q.userId,
    username: q.username,
    amount: num(q.amount),
    months: Math.round(num(q.months)),
    reason: q.reason,
    status: q.status,
    created_at: q.createdAt,
    reviewed_at: q.reviewedAt ?? null,
    review_note: q.reviewNote ?? null,
  };
}

function loanRequestFromRow(r: Row): LoanRequest {
  return {
    id: str(r.id),
    memberId: str(r.member_id),
    userId: str(r.user_id),
    username: str(r.username),
    amount: num(r.amount),
    months: Math.round(num(r.months)),
    reason: str(r.reason),
    status: r.status === "approved" ? "approved" : r.status === "rejected" ? "rejected" : "pending",
    createdAt: str(r.created_at),
    reviewedAt: r.reviewed_at == null ? undefined : str(r.reviewed_at),
    reviewNote: r.review_note == null ? undefined : str(r.review_note),
  };
}

const TABLES: TableSpec[] = [
  { name: "items", order: "desc", pick: (db) => db.items, toRow: (e) => itemToRow(e as Item) },
  { name: "users", order: "asc", pick: (db) => db.users, toRow: (e) => userToRow(e as User) },
  // جلسه ۳۱ — ردیف bank_settings هرگز ord نمی‌گیرد: این جدول در Supabase ستون ord
  // ندارد (تنها جدول بین ۹ جدول؛ مایگریشن ۲۰۲۶۱۱۲۵) و فرستادن ord در upsert باعث
  // خطای PGRST204 و fallback بی‌صدای فایل می‌شد → تنظیمات (از جمله شماره کارت
  // واریز) ظاهراً «ذخیره» می‌شد ولی در دیتابیس هیچ ثبت نمی‌شد.
  { name: "bank_settings", order: "asc", noOrd: true, pick: (db) => [db.bank.settings], toRow: (e) => settingsToRow(e as BankSettings) },
  { name: "bank_members", order: "desc", pick: (db) => db.bank.members, toRow: (e) => memberToRow(e as BankMember) },
  { name: "bank_deposits", order: "desc", pick: (db) => db.bank.deposits, toRow: (e) => depositToRow(e as BankDeposit) },
  { name: "bank_loans", order: "desc", pick: (db) => db.bank.loans, toRow: (e) => loanToRow(e as BankLoan) },
  { name: "bank_audit", order: "desc", pick: (db) => db.bank.auditLog, toRow: (e) => auditToRow(e as BankAudit) },
  { name: "payment_requests", order: "desc", pick: (db) => db.paymentRequests, toRow: (e) => paymentRequestToRow(e as PaymentRequest) },
  { name: "loan_requests", order: "desc", pick: (db) => db.loanRequests, toRow: (e) => loanRequestToRow(e as LoanRequest) },
];

/** آخرین وضعیت ردیف‌ها که از دیتابیس خوانده/نوشته شده — مبنا تشخیص تغییرات */
type Snap = Partial<Record<string, Row[]>>;
let snap: Snap | null = null;

/**
 * کپی عمیق snapshot: ردیف‌ها حاوی ارجاع به آرایه‌های زنده مدل داده‌اند
 * (schedule/payments/deposit_titles)؛ اگر clone نشوند، تغییر درجای همان آرایه‌ها
 * در snapshot هم دیده می‌شود و rowsEqual تغییر را نمی‌بیند و write خام می‌ماند.
 */
function cloneSnap(source: Record<string, Row[]>): Record<string, Row[]> {
  const out: Record<string, Row[]> = {};
  for (const key of Object.keys(source)) {
    out[key] = JSON.parse(JSON.stringify(source[key])) as Row[];
  }
  return out;
}

/** حذف ord از ردیف‌های قبلی جدول‌های بدون ستون ord (مقایسه تمیز) */
function stripOrd(r: Row): Row {
  if (!("ord" in r)) return r;
  const copy: Row = {};
  for (const k of Object.keys(r)) {
    if (k !== "ord") copy[k] = r[k];
  }
  return copy;
}

/** stringify با کلیدهای مرتب‌شده — مقایسه معنایی دو طرف json/jsonb؛
 *  ترتیب کلید در jsonb حفظ نمی‌شود و stringify ساده همیشه تغییر کاذب می‌ساخت */
function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return "[" + value.map(stableStringify).join(",") + "]";
  }
  if (value && typeof value === "object") {
    const src = value as Row;
    const keys = Object.keys(src).sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + stableStringify(src[k])).join(",") + "}";
  }
  return JSON.stringify(value);
}

/** مقایسه دو ردیف: فیلدهای تخت با === (سریع، حتی برای رسیدهای بزرگ) و آبجکت‌ها/آرایه‌ها
 *  با stringify پایدار (کلیدهای مرتب — مستقل از تفاوت ترتیب کلید json/jsonb) */
function rowsEqual(a: Row, b: Row): boolean {
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (const key of keys) {
    const va = a[key];
    const vb = b[key];
    if (va !== null && typeof va === "object") {
      if (stableStringify(va) !== stableStringify(vb)) return false;
    } else if (va !== vb) return false;
  }
  return true;
}

/**
 * ساخت ردیف‌های یک جدول از روی آرایه مدل داده. ردیف‌های موجود ord خودشان را
 * نگه می‌دارند و ردیف‌های جدید مقدار میانی بین همسایه‌ها می‌گیرند؛ برای
 * جدول‌های «جدیدترین اول» علامت منفی می‌خورند تا ORDER BY ord DESC همان ترتیب
 * آرایه را برگرداند.
 */
function buildRows(spec: TableSpec, entities: unknown[], snapRows: Row[] | undefined): Row[] {
  const desc = spec.order === "desc";
  const snapOrd = new Map<string, number>();
  if (snapRows) {
    for (const r of snapRows) {
      const ord = Number(r.ord ?? 0);
      snapOrd.set(str(r.id), desc ? -ord : ord);
    }
  }
  const ids = entities.map((e) => str(spec.toRow(e).id));
  const rows: Row[] = [];
  let prev: number | null = null;
  for (let i = 0; i < entities.length; i++) {
    const row = spec.toRow(entities[i]);
    const known = snapOrd.get(str(row.id));
    if (known !== undefined) {
      prev = known;
      rows.push({ ...row, ord: desc ? -known : known });
      continue;
    }
    let next: number | null = null;
    for (let j = i + 1; j < entities.length; j++) {
      const found = snapOrd.get(ids[j]);
      if (found !== undefined) {
        next = found;
        break;
      }
    }
    if (next === null) next = (prev ?? -1) + 2;
    if (prev === null) prev = next - 2;
    const at: number = (prev + next) / 2;
    prev = at;
    rows.push({ ...row, ord: desc ? -at : at });
  }
  // جدول‌های بدون ستون ord (فعلاً فقط bank_settings): ord ساخته‌شده حذف می‌شود
  if (spec.noOrd) {
    for (const r of rows) delete r.ord;
  }
  return rows;
}

/** حالت ذخیره‌سازی فعلی: «supabase» یعنی ماندگار در دیتابیس؛ «file» فقط اجرای محلی بدون متغیرها */
export function storageMode(): "supabase" | "file" {
  return getSupabase() ? "supabase" : "file";
}

/** خواندن همه جدول‌ها به‌صورت موازی و بازسازی مدل داده */
async function sbReadAll(
  client: SupabaseClient,
): Promise<{ parsed: Partial<Database>; rows: Record<string, Row[]> }> {
  const [itemsQ, usersQ, settingsQ, membersQ, depositsQ, loansQ, auditQ, payQ, loanQ] =
    await Promise.all([
      client.from("items").select("*").order("ord", { ascending: false }),
      client.from("users").select("*").order("ord", { ascending: true }),
      client.from("bank_settings").select("*").eq("id", 1).maybeSingle(),
      client.from("bank_members").select("*").order("ord", { ascending: false }),
      client.from("bank_deposits").select("*").order("ord", { ascending: false }),
      client.from("bank_loans").select("*").order("ord", { ascending: false }),
      client.from("bank_audit").select("*").order("ord", { ascending: false }),
      client.from("payment_requests").select("*").order("ord", { ascending: false }),
      client.from("loan_requests").select("*").order("ord", { ascending: false }),
    ]);
  const error =
    itemsQ.error ??
    usersQ.error ??
    settingsQ.error ??
    membersQ.error ??
    depositsQ.error ??
    loansQ.error ??
    auditQ.error ??
    payQ.error ??
    loanQ.error;
  if (error) throw error;

  const rows: Record<string, Row[]> = {
    items: (itemsQ.data ?? []) as Row[],
    users: (usersQ.data ?? []) as Row[],
    bank_settings: settingsQ.data ? [settingsQ.data as Row] : [],
    bank_members: (membersQ.data ?? []) as Row[],
    bank_deposits: (depositsQ.data ?? []) as Row[],
    bank_loans: (loansQ.data ?? []) as Row[],
    bank_audit: (auditQ.data ?? []) as Row[],
    payment_requests: (payQ.data ?? []) as Row[],
    loan_requests: (loanQ.data ?? []) as Row[],
  };

  const parsed: Partial<Database> = {
    items: rows.items.map(itemFromRow),
    users: rows.users.map(userFromRow),
    bank: {
      settings: rows.bank_settings.length
        ? settingsFromRow(rows.bank_settings[0])
        : { ...DEFAULT_BANK.settings },
      members: rows.bank_members.map(memberFromRow),
      deposits: rows.bank_deposits.map(depositFromRow),
      loans: rows.bank_loans.map(loanFromRow),
      auditLog: rows.bank_audit.map(auditFromRow),
    },
    sessions: [],
    paymentRequests: rows.payment_requests.map(paymentRequestFromRow),
    loanRequests: rows.loan_requests.map(loanRequestFromRow),
  };
  return { parsed, rows };
}

/**
 * همگام‌سازی مدل داده با جدول‌ها: فقط ردیف‌های تغییرکرده upsert و ردیف‌های حذف‌شده
 * delete می‌شوند. اگر snapshot خواندن موجود نبود (خطای موقت خواندن)، فقط upsert
 * انجام می‌شود و هیچ چیزی حذف نمی‌شود تا داده‌ای از دست نرود.
 */
async function sbSyncAll(client: SupabaseClient, db: Database) {
  const nextRows: Record<string, Row[]> = {};
  await Promise.all(
    TABLES.map(async (spec) => {
      const entities = spec.pick(db);
      const prevRows = snap?.[spec.name];
      const rows = buildRows(spec, entities, prevRows);
      nextRows[spec.name] = rows;
      if (!prevRows) {
        if (rows.length) {
          const { error } = await client.from(spec.name).upsert(rows);
          if (error) throw error;
        }
        return;
      }
      const prevById = new Map(
        prevRows.map((r) => [str(r.id), spec.noOrd ? stripOrd(r) : r]),
      );
      const dirty = rows.filter((r) => {
        const before = prevById.get(str(r.id));
        return !before || !rowsEqual(before, r);
      });
      const currentIds = new Set(rows.map((r) => str(r.id)));
      const removed = prevRows
        .filter((r) => !currentIds.has(str(r.id)))
        .map((r) => str(r.id));
      if (dirty.length) {
        const { error } = await client.from(spec.name).upsert(dirty);
        if (error) throw error;
      }
      if (removed.length) {
        const { error } = await client.from(spec.name).delete().in("id", removed);
        if (error) throw error;
      }
    }),
  );
  snap = cloneSnap(nextRows);
}

/**
 * مایگریشن داده کاربران: رکوردهای قدیمی که فیلدهای passwordLoginEnabled و
 * updatedAt را ندارند تکمیل می‌شوند (پیش‌فرض: ورود با رمز مجاز). رکوردهای ناقص
 * (بدون id/username/hash) کنار گذاشته می‌شوند تا هرگز نشست نامعتبر ساخته نشود.
 */
function normalizeUsers(users: unknown): User[] {
  if (!Array.isArray(users)) return [];
  const out: User[] = [];
  for (const raw of users) {
    if (!raw || typeof raw !== "object") continue;
    const u = raw as Partial<User>;
    if (
      typeof u.id !== "string" ||
      typeof u.username !== "string" ||
      typeof u.passwordHash !== "string" ||
      typeof u.salt !== "string"
    ) {
      continue;
    }
    out.push({
      id: u.id,
      username: u.username,
      passwordHash: u.passwordHash,
      salt: u.salt,
      role: u.role === "admin" ? "admin" : "member",
      fullName: typeof u.fullName === "string" ? u.fullName : "",
      phone: typeof u.phone === "string" ? u.phone : "",
      memberId: typeof u.memberId === "string" ? u.memberId : null,
      active: u.active !== false,
      passwordLoginEnabled: u.passwordLoginEnabled !== false,
      createdAt:
        typeof u.createdAt === "string" ? u.createdAt : "2026-01-01T00:00:00.000Z",
      updatedAt:
        typeof u.updatedAt === "string" ? u.updatedAt : "2026-01-01T00:00:00.000Z",
    });
  }
  return out;
}

function normalizeDb(parsed: Partial<Database>): Database {
  const db: Database = {
    items: (parsed.items ?? seed.items).map((item) => ({
      ...item,
      kind: normalizeKind(item.kind),
    })),
    bank: normalizeBank(parsed.bank),
    users: normalizeUsers(parsed.users),
    sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
    paymentRequests: Array.isArray(parsed.paymentRequests) ? parsed.paymentRequests : [],
    loanRequests: Array.isArray(parsed.loanRequests) ? parsed.loanRequests : [],
  };
  ensureDefaultAdmin(db);
  return db;
}

async function readDb(): Promise<Database> {
  const client = getSupabase();
  if (client) {
    try {
      const { parsed, rows } = await sbReadAll(client);
      snap = cloneSnap(rows);
      return normalizeDb(parsed);
    } catch (err) {
      // خطای موقت خواندن: مثل نبودِ داده رفتار می‌کنیم (داده seed)؛ در این حالت
      // writeDb فقط upsert می‌کند و هیچ چیز حذف نمی‌کند تا داده از دست نرود.
      console.error("supabase: خواندن دیتابیس ناموفق بود؛ داده seed استفاده می‌شود:", err);
      snap = null;
      return normalizeDb({} as Partial<Database>);
    }
  }
  try {
    const raw = await readFile(DATA_FILE, "utf8");
    return normalizeDb(JSON.parse(raw) as Partial<Database>);
  } catch {
    // seed (data/db.json) فیلد memberNotifCursors را ندارد؛ normalizeBank مقدار
    // پیش‌فرض خالی را از DEFAULT_BANK.settings پر می‌کند.
    return normalizeDb(seed as unknown as Partial<Database>);
  }
}

async function writeDb(db: Database) {
  const client = getSupabase();
  if (client) {
    try {
      await sbSyncAll(client, db);
      return;
    } catch (err) {
      // آخرین لایه محافظت: اگر نوشتن در Supabase موقتاً شکست بخورد، همان فراخوانی
      // در فایل محلی/tmp ذخیره می‌شود تا عملیات کاربر از دست نرود.
      console.error("supabase: نوشتن ناموفق بود؛ ذخیره در فایل:", err);
    }
  }
  const raw = JSON.stringify(db, null, 2);
  await mkdir(path.dirname(DATA_FILE), { recursive: true });
  await writeFile(DATA_FILE, raw, "utf8");
}

export async function getItems(kind?: ItemKind) {
  const db = await readDb();
  return kind ? db.items.filter((item) => item.kind === kind) : db.items;
}

export async function createItem(input: {
  title: string;
  note: string;
  kind?: ItemKind;
}) {
  const db = await readDb();
  const item: Item = {
    id: Date.now().toString(),
    title: input.title.trim(),
    note: input.note.trim(),
    done: false,
    createdAt: new Date().toISOString(),
    kind: normalizeKind(input.kind),
  };
  db.items.unshift(item);
  await writeDb(db);
  return item;
}

export async function updateItem(
  id: string,
  patch: Partial<Pick<Item, "title" | "note" | "done">>,
) {
  const db = await readDb();
  const index = db.items.findIndex((item) => item.id === id);
  if (index === -1) {
    return null;
  }
  db.items[index] = { ...db.items[index], ...patch };
  await writeDb(db);
  return db.items[index];
}

export async function deleteItem(id: string) {
  const db = await readDb();
  const next = db.items.filter((item) => item.id !== id);
  if (next.length === db.items.length) {
    return false;
  }
  db.items = next;
  await writeDb(db);
  return true;
}

// ---------- فم بانک: ذخیره‌سازی و عملیات اعضا ----------

const AUDIT_LIMIT = 1000;

function addAudit(
  bank: BankDatabase,
  action: string,
  kind: string,
  recordId: string,
  detail: string,
) {
  bank.auditLog.unshift({
    id: bankUid(),
    at: new Date().toISOString(),
    action,
    kind,
    recordId,
    detail,
  });
  if (bank.auditLog.length > AUDIT_LIMIT) {
    bank.auditLog.length = AUDIT_LIMIT;
  }
}

/**
 * جلسه ۴۸ — حذف رکوردهای سوابق به درخواست کاربر («در پارت سوابق بتوان سوابق
 * را حذف کرد در صورت نیاز»). یا شناسه‌های مشخص یا همه رکوردها؛ خودِ حذف هم
 * یک رکورد سابقه ثبت می‌کند تا ردیابی بماند.
 */
export async function deleteBankAuditEntries(
  input: { ids?: string[]; all?: boolean },
): Promise<number> {
  const db = await readDb();
  const before = db.bank.auditLog.length;
  if (input.all) {
    db.bank.auditLog = [];
  } else if (input.ids && input.ids.length > 0) {
    const wanted = new Set(input.ids);
    db.bank.auditLog = db.bank.auditLog.filter((a) => !wanted.has(a.id));
  }
  const removed = before - db.bank.auditLog.length;
  if (removed > 0) {
    addAudit(
      db.bank,
      "حذف",
      "سوابق",
      input.all ? "*" : (input.ids ?? []).join(","),
      `${removed.toLocaleString("fa-IR")} رکورد سابقه حذف شد.`,
    );
    await writeDb(db);
  }
  return removed;
}


export async function getBank(): Promise<BankDatabase> {
  const db = await readDb();
  // جلسه ۷۸ — تعمیر در حافظهٔ paidAtهای خراب (متن شمسی که با new Date به میلادیِ
  // سال ~۱۴۰۵ ذخیره شده)؛ بدون نوشتن در دیتابیس — با اولین عملیات بعدی خود به‌روز می‌شود
  db.bank.loans = db.bank.loans.map((loan) => {
    if (!loan.payments?.length) return loan;
    let changed = false;
    const payments = loan.payments.map((p) => {
      const fixed = interpretStoredDate(p.paidAt);
      if (!fixed) return p;
      const iso = fixed.toISOString();
      if (iso === p.paidAt) return p;
      changed = true;
      return { ...p, paidAt: iso };
    });
    return changed ? { ...loan, payments } : loan;
  });
  return db.bank;
}

export async function createBankMember(input: {
  name: string;
  shares: number;
  phone?: string;
  gender?: BankMember["gender"];
  note?: string;
}): Promise<BankMember> {
  const db = await readDb();
  const member: BankMember = {
    id: bankUid(),
    name: input.name.trim(),
    shares: input.shares,
    phone: input.phone?.trim() ?? "",
    gender: input.gender === "female" ? "female" : "male",
    note: input.note?.trim() ?? "",
    totalDeposited: 0,
    settled: false,
    settledAt: null,
    settlementClaim: null,
    settlementDebt: null,
    settlementNet: null,
    createdAt: new Date().toISOString(),
  };
  db.bank.members.unshift(member);
  addAudit(db.bank, "ثبت", "عضو", member.id, `عضو «${member.name}» با ${member.shares} سهم ثبت شد.`);
  await writeDb(db);
  return member;
}

export async function updateBankMember(
  id: string,
  patch: Partial<
    Pick<
      BankMember,
      "name" | "shares" | "phone" | "gender" | "note" | "createdAt" | "shareDueExempt"
    >
  >,
): Promise<BankMember | null> {
  const db = await readDb();
  const index = db.bank.members.findIndex((m) => m.id === id);
  if (index === -1) {
    return null;
  }
  // جلسهٔ ۱۰۰ — رکورد قبلی قبل از overwrite نگه داشته می‌شود؛ در کد جلسهٔ ۹۹
  // مقایسهٔ createdAtChanged بعد از «db.bank.members[index] = next» انجام می‌شد
  // و چون next.createdAt همان patch بود، پیام audit «تاریخ عضویت به‌روزرسانی شد»
  // هرگز ثبت نمی‌شد — باگ اصلاح شد.
  const prev = db.bank.members[index];
  const next: BankMember = { ...db.bank.members[index] };
  if (patch.name !== undefined) next.name = patch.name.trim();
  if (patch.shares !== undefined) next.shares = patch.shares;
  if (patch.phone !== undefined) next.phone = patch.phone.trim();
  if (patch.gender !== undefined) next.gender = patch.gender;
  if (patch.note !== undefined) next.note = patch.note.trim();
  if (patch.createdAt !== undefined) next.createdAt = patch.createdAt;
  // جلسهٔ ۱۰۰ — فلگ معافیت از پرداخت ثابت در settings.memberFlags ذخیره می‌شود
  // (جدول members ستون jsonb ندارد)؛ false = حذف فلگ. مقدار جدید روی عضو
  // برگشتی هم اعمال می‌شود تا پاسخ API همان لحظه درست باشد.
  const exemptBefore = next.shareDueExempt === true;
  const exemptAfter = patch.shareDueExempt === true;
  const exemptChanged = patch.shareDueExempt !== undefined && exemptBefore !== exemptAfter;
  if (patch.shareDueExempt !== undefined) next.shareDueExempt = exemptAfter;
  const memberUnchanged =
    JSON.stringify(next) ===
    JSON.stringify(
      patch.shareDueExempt !== undefined
        ? { ...prev, shareDueExempt: exemptBefore }
        : prev,
    );
  if (memberUnchanged && !exemptChanged) {
    return next;
  }
  db.bank.members[index] = next;
  if (exemptChanged) {
    if (exemptAfter) {
      db.bank.settings.memberFlags[id] = { shareDueExempt: true };
    } else {
      delete db.bank.settings.memberFlags[id];
    }
  }
  // جلسهٔ ۹۹ — اگر تاریخ عضویت دستی تغییر کرده در پیام audit ذکر شود
  const createdAtChanged =
    patch.createdAt !== undefined && patch.createdAt !== prev.createdAt;
  // جلسهٔ ۱۰۰ — تغییر معافیت از پرداخت ثابت هم در پیام audit می‌آید
  const exemptNote = exemptChanged
    ? exemptAfter
      ? "؛ عضو از پرداخت ثابت ماهانهٔ سهام معاف شد."
      : "؛ معافیت از پرداخت ثابت ماهانهٔ سهام برداشته شد."
    : "";
  addAudit(
    db.bank,
    "ویرایش",
    "عضو",
    id,
    createdAtChanged
      ? `اطلاعات عضو «${next.name}» ویرایش شد؛ تاریخ عضویت به‌روزرسانی شد${exemptNote.replace("؛", " و")}.`
      : `اطلاعات عضو «${next.name}» ویرایش شد${exemptNote}.`,
  );
  await writeDb(db);
  return next;
}

export async function deleteBankMember(id: string): Promise<BankMember | null> {
  const db = await readDb();
  const index = db.bank.members.findIndex((m) => m.id === id);
  if (index === -1) {
    return null;
  }
  const [removed] = db.bank.members.splice(index, 1);
  addAudit(db.bank, "حذف", "عضو", id, `عضو «${removed.name}» حذف شد.`);
  await writeDb(db);
  return removed;
}

// ---------- فم بانک: عملیات واریزی‌ها ----------

// انواع تراکنش در lib/deposit-types.ts تعریف و از بالای همین فایل re-export شده‌اند

/** جلسه ۵۹ — ایندکس عنوان آمادهٔ هر نوع در تنظیمات؛ عنوان پیش‌فرض هر نوع اگر
 *  فهرست عنوان‌ها کوتاه‌تر باشد. */
const DEPOSIT_TITLE_INDEX: Record<BankDepositType, number> = {
  share: 0,
  loan_interest: 1,
  profit: 2,
  misc: 3,
  withdraw_misc: 4,
  installment: 5,
  withdraw_share: 6,
  withdraw_installment: 7,
  withdraw_profit: 8,
};

const DEPOSIT_TITLE_FALLBACK: Record<BankDepositType, string> = {
  share: "واریز سهام بانک",
  loan_interest: "سود بانک",
  profit: "سود بانک",
  misc: "واریز متفرقه",
  withdraw_misc: "برداشت متفرقه",
  installment: "پرداخت قسط",
  withdraw_share: "برداشت سهام",
  withdraw_installment: "برداشت قسط",
  withdraw_profit: "برداشت سود بانک",
};

function defaultDepositTitle(bank: BankDatabase, type: BankDepositType): string {
  const titles = bank.settings.depositTitles ?? [];
  return titles[DEPOSIT_TITLE_INDEX[type]] ?? DEPOSIT_TITLE_FALLBACK[type];
}

/** totalDeposited هر عضو = جمع خالص واریزی‌های همان عضو — جلسه ۵۸: برداشت متفرقه از آن کسر
 *  می‌شود؛ جلسه ۵۹: همهٔ انواع برداشت (withdraw_*) از آن کسر می‌شوند */
function recalcMemberTotals(bank: BankDatabase) {
  bank.members.forEach((m) => {
    m.totalDeposited = bank.deposits
      .filter((d) => d.memberId === m.id)
      .reduce(
        (sum, d) => sum + (isWithdrawType(d.type) ? -1 : 1) * Number(d.amount || 0),
        0,
      );
  });
}

function faAmount(amount: number): string {
  return Number(amount).toLocaleString("fa-IR");
}

/** ساخت یک رکورد واریزی/برداشت — مشترک بین ثبت تکی و دسته‌ای (جلسه ۵۸) */
function buildBankDepositRecord(
  bank: BankDatabase,
  input: {
    type: BankDepositType;
    member: BankMember | null;
    fallbackName?: string;
    title?: string;
    amount: number;
    periodKey?: string;
    createdAt?: string;
  },
): BankDeposit {
  const fallback =
    input.fallbackName?.trim() || DEPOSIT_TITLE_FALLBACK[input.type];
  return {
    id: bankUid(),
    memberId: input.member ? input.member.id : null,
    memberName: input.member ? input.member.name : fallback,
    type: input.type,
    title: input.title?.trim() || defaultDepositTitle(bank, input.type),
    amount: input.amount,
    periodKey:
      input.type === "share" ? parseSharePeriod(input.periodKey ?? "", new Date()) : "",
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
}

export type CreateBankDepositsInput = {
  type: BankDepositType;
  /** شناسهٔ اعضای هدف — یک یا چند عضو؛ null/خالی = یک رکورد بدون عضو (متفرقه) */
  memberIds: string[] | null;
  /** فقط وقتی چند عضو انتخاب شده: perMember = مبلغ برای هر عضو، total = مبلغ کل تقسیم مساوی */
  splitMode?: "perMember" | "total";
  amount: number;
  memberName?: string;
  title?: string;
  periodKey?: string;
};

// جلسهٔ ۱۱۲ — اعلان‌های رویدادی عضو (منبع اعلان سیستم اندروید APK)

/** سقف نگهداری اعلان‌های رویدادی در تنظیمات (قدیمی‌ها خودبه‌خود حذف می‌شوند) */
const MEMBER_EVENTS_MAX = 200;

/** اطمینان از شکل درست memberEvents در تنظیمات — بکاپ‌های قدیمی این فیلد را ندارند */
function ensureMemberEvents(db: Database): BankMemberEvent[] {
  const raw = db.bank.settings.memberEvents;
  if (!Array.isArray(raw)) {
    db.bank.settings.memberEvents = [];
    return db.bank.settings.memberEvents;
  }
  return raw;
}

/** افزودن اعلان رویدادی برای کاربر عضو — بدون writeDb، داخل همان تراکنشِ فراخوان */
function addMemberEvent(
  db: Database,
  input: {
    userId: string;
    kind: BankMemberEvent["kind"];
    title: string;
    body: string;
    at?: string;
  },
): void {
  const events = ensureMemberEvents(db);
  events.unshift({
    id: bankUid(),
    userId: input.userId,
    kind: input.kind,
    title: input.title,
    body: input.body,
    at: input.at ?? new Date().toISOString(),
  });
  if (events.length > MEMBER_EVENTS_MAX) {
    events.length = MEMBER_EVENTS_MAX;
  }
}

/** اعلان‌های رویدادی عضو بعد از یک لحظهٔ مشخص — منبع اعلان سیستم اندروید (APK) */
export async function getMemberEventsForPoll(
  userId: string,
  since: string,
): Promise<BankMemberEvent[]> {
  const db = await readDb();
  return ensureMemberEvents(db)
    .filter((e) => e.userId === userId && (!since || e.at > since))
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 20);
}

/**
 * جلسه ۵۸ — ثبت تراکنش دسته‌ای: یک یا چند عضو یا همهٔ اعضا.
 * تقسیم سود و واریزی متفرقهٔ گروهی با همین تابع ثبت می‌شود؛ برای «مبلغ کل،
 * تقسیم مساوی» باقیماندهٔ تقسیم به اعضای اول داده می‌شود تا جمع دقیقاً برابر
 * مبلغ کل بماند. هر فراخوانی = یک رکورد audit خلاصه.
 */
export async function createBankDeposits(
  input: CreateBankDepositsInput,
): Promise<BankDeposit[]> {
  const db = await readDb();
  const ids = (input.memberIds ?? []).map((id) => id.trim()).filter(Boolean);
  const targets: (BankMember | null)[] =
    ids.length > 0
      ? ids
          .map((id) => db.bank.members.find((m) => m.id === id))
          .filter((m): m is BankMember => Boolean(m))
      : [null];
  const amounts: number[] =
    targets.length === 1
      ? [input.amount]
      : input.splitMode === "total"
        ? (() => {
            const base = Math.floor(input.amount / targets.length);
            const rem = input.amount - base * targets.length;
            return targets.map((_, i) => (i < rem ? base + 1 : base));
          })()
        : targets.map(() => input.amount);
  const createdAt = new Date().toISOString();
  const created = targets.map((member, i) =>
    buildBankDepositRecord(db.bank, {
      type: input.type,
      member,
      fallbackName: input.memberName,
      title: input.title,
      amount: amounts[i],
      periodKey: input.periodKey,
      createdAt,
    }),
  );
  db.bank.deposits.unshift(...created);
  recalcMemberTotals(db.bank);
  const total = amounts.reduce((sum, a) => sum + a, 0);
  const isWithdraw = isWithdrawType(input.type);
  const kindLabel = input.title?.trim() || defaultDepositTitle(db.bank, input.type);
  const action = isWithdraw ? "برداشت" : "واریزی";
  let detail: string;
  if (targets.length === 1) {
    const member = targets[0];
    detail = isWithdraw
      ? `برداشت «${kindLabel}» به مبلغ ${faAmount(total)} تومان ${
          member ? `از حساب عضو «${member.name}»` : "از موجودی بانک (بدون عضو)"
        } ثبت شد.`
      : `${action} «${kindLabel}» به مبلغ ${faAmount(total)} تومان ${
          member ? `برای عضو «${member.name}»` : "بدون عضو (متفرقه)"
        } ثبت شد.`;
  } else {
    detail = isWithdraw
      ? `برداشت «${kindLabel}» جمعاً ${faAmount(total)} تومان از حساب ${faAmount(targets.length)} عضو ثبت شد.`
      : `${action} «${kindLabel}» جمعاً ${faAmount(total)} تومان برای ${faAmount(targets.length)} عضو ثبت شد.`;
  }
  addAudit(db.bank, "ثبت", action, created[0].id, detail);
  // جلسهٔ ۱۱۲ — اعلان رویدادی «پرداخت سهام ثبت شد» برای واریزی سهامی که مدیر
  // مستقیم ثبت می‌کند؛ پرداخت‌هایی که از مسیر درخواست عضو تأیید می‌شوند اینجا
  // رد نمی‌شوند چون اعلان «بررسی درخواست» را reviewPaymentRequest می‌سازد تا
  // عضو دو اعلان دوبله نگیرد.
  if (input.type === "share") {
    targets.forEach((member, i) => {
      if (!member) return;
      const user = db.users.find((u) => u.role === "member" && u.memberId === member.id);
      if (!user) return;
      addMemberEvent(db, {
        userId: user.id,
        kind: "share",
        title: "پرداخت سهام شما ثبت شد",
        body: `واریزی سهام به مبلغ ${faAmount(amounts[i])} تومان در بانک ثبت شد.`,
        at: createdAt,
      });
    });
  }
  await writeDb(db);
  return created;
}

/** ثبت تکی — برای سازگاری با فراخوان‌های قدیمی؛ از createBankDeposits استفاده می‌کند */
export async function createBankDeposit(input: {
  type: BankDepositType;
  memberId: string | null;
  memberName?: string;
  title?: string;
  amount: number;
  periodKey?: string;
}): Promise<BankDeposit> {
  const created = await createBankDeposits({
    type: input.type,
    memberIds: input.memberId ? [input.memberId] : null,
    amount: input.amount,
    memberName: input.memberName,
    title: input.title,
    periodKey: input.periodKey,
  });
  return created[0];
}

export type BankDepositPatch = {
  type?: BankDepositType;
  memberId?: string | null;
  memberName?: string;
  title?: string;
  amount?: number;
  periodKey?: string;
};

export async function updateBankDeposit(
  id: string,
  patch: BankDepositPatch,
): Promise<BankDeposit | null> {
  const db = await readDb();
  const index = db.bank.deposits.findIndex((d) => d.id === id);
  if (index === -1) {
    return null;
  }
  const prev = db.bank.deposits[index];
  const next: BankDeposit = { ...prev };
  if (patch.type !== undefined) next.type = patch.type;
  if (patch.memberId !== undefined) {
    const member = patch.memberId
      ? db.bank.members.find((m) => m.id === patch.memberId) ?? null
      : null;
    next.memberId = member ? member.id : null;
    next.memberName = member
      ? member.name
      : patch.memberName?.trim() || "واریزی متفرقه";
  } else if (patch.memberName !== undefined && next.memberId === null) {
    next.memberName = patch.memberName.trim() || "واریزی متفرقه";
  }
  if (patch.title !== undefined && patch.title.trim()) {
    next.title = patch.title.trim();
  }
  if (patch.amount !== undefined) next.amount = patch.amount;
  if (next.type === "share") {
    next.periodKey =
      patch.periodKey !== undefined
        ? parseSharePeriod(patch.periodKey, new Date())
        : next.periodKey || parseSharePeriod("", new Date());
  } else {
    next.periodKey = "";
  }
  if (JSON.stringify(next) === JSON.stringify(prev)) {
    return next;
  }
  db.bank.deposits[index] = next;
  recalcMemberTotals(db.bank);
  addAudit(
    db.bank,
    "ویرایش",
    isWithdrawType(next.type) ? "برداشت" : "واریزی",
    id,
    `${isWithdrawType(next.type) ? "برداشت" : "واریزی"} «${next.title}» به مبلغ ${faAmount(next.amount)} تومان ویرایش شد.`,
  );
  await writeDb(db);
  return next;
}

export async function deleteBankDeposit(id: string): Promise<BankDeposit | null> {
  const db = await readDb();
  const index = db.bank.deposits.findIndex((d) => d.id === id);
  if (index === -1) {
    return null;
  }
  const [removed] = db.bank.deposits.splice(index, 1);
  recalcMemberTotals(db.bank);
  addAudit(
    db.bank,
    "حذف",
    isWithdrawType(removed.type) ? "برداشت" : "واریزی",
    id,
    `${isWithdrawType(removed.type) ? "برداشت" : "واریزی"} «${removed.title}» به مبلغ ${faAmount(removed.amount)} تومان حذف شد.`,
  );
  await writeDb(db);
  return removed;
}

// ---------- فم بانک: عملیات وام‌ها و اقساط ----------

export async function createBankLoan(input: {
  memberId: string;
  principal: number;
  interestAmount: number;
  interestMode: BankLoan["interestMode"];
  installmentCount: number;
  firstDue: string;
  scheduleMode: "auto" | "manual";
  manualText?: string;
  note?: string;
  /** جلسه ۸۲ — ثبت واریز در استپ آخر ویزارد: روز واریز + پیوست عکس/متن + یادداشت */
  deposit?: {
    day: string;
    attachment?: { kind: "image"; data: string; name?: string } | { kind: "text"; data: string };
    note?: string;
  };
}): Promise<BankLoan> {
  const db = await readDb();
  const member = db.bank.members.find((m) => m.id === input.memberId);
  if (!member) {
    throw new Error("عضو انتخاب‌شده پیدا نشد.");
  }
  const { totalAmount, disbursedAmount } = loanTotals(
    input.principal,
    input.interestAmount,
    input.interestMode,
  );
  const schedule = makeSchedule({
    total: totalAmount,
    months: input.installmentCount,
    firstDue: input.firstDue,
    mode: input.scheduleMode,
    manualText: input.manualText,
  });
  // جلسه ۸۲ — اعتبارسنجی رکورد واریز پیش از ساختن وام؛ خطا یعنی وامی ثبت نمی‌شود
  const deposit = normalizeLoanDeposit({
    day: input.deposit?.day ?? "",
    attachment: input.deposit?.attachment,
    note: input.deposit?.note ?? "",
    registeredAt: new Date().toISOString(),
  });
  if (input.deposit && !deposit) {
    throw new Error("رکورد واریز معتبر نیست؛ روز واریز را شمسی (۱۴۰۵/۰۹/۰۵) وارد کنید و پیوست را درست انتخاب کنید.");
  }
  const loan: BankLoan = {
    id: bankUid(),
    memberId: member.id,
    memberName: member.name,
    principal: input.principal,
    interestMode: input.interestMode,
    interestAmount: input.interestAmount,
    totalAmount,
    disbursedAmount,
    installmentCount: input.installmentCount,
    schedule,
    payments: [],
    status: "active",
    note: input.note?.trim() ?? "",
    createdAt: new Date().toISOString(),
  };
  db.bank.loans.unshift(loan);
  if (!db.bank.settings.loanDeposits) db.bank.settings.loanDeposits = {};
  if (deposit) {
    db.bank.settings.loanDeposits[loan.id] = deposit;
  }
  addAudit(
    db.bank,
    "ثبت",
    "وام",
    loan.id,
    `وام ${faAmount(input.principal)} تومانی برای عضو «${member.name}» با ${input.installmentCount} قسط و کل بازپرداخت ${faAmount(totalAmount)} تومان ثبت شد.${
      deposit ? ` روز واریز: ${deposit.day}${deposit.attachment ? ` با پیوست ${deposit.attachment.kind === "image" ? "عکس" : "متن"}` : ""}.` : ""
    }`,
  );
  // جلسهٔ ۱۱۲ — اعلان رویدادی «وام جدید ثبت شد» برای کاربر عضو (اعلان سیستم APK)
  const loanUser = db.users.find((u) => u.role === "member" && u.memberId === member.id);
  if (loanUser) {
    addMemberEvent(db, {
      userId: loanUser.id,
      kind: "loan",
      title: "وام جدید برای شما ثبت شد",
      body: `وام ${faAmount(input.principal)} تومانی با ${faAmount(input.installmentCount)} قسط برای شما ثبت شد.`,
      at: loan.createdAt,
    });
  }
  await writeDb(db);
  return loan;
}

/** ثبت/ویرایش رکورد واریز یک وام موجود — همان قواعد استپ «ثبت واریز» ویزارد (جلسه ۸۲) */
export async function setBankLoanDeposit(
  loanId: string,
  input: {
    day: string;
    attachment?: { kind: "image"; data: string; name?: string } | { kind: "text"; data: string };
    note?: string;
  },
): Promise<BankLoanDeposit | null> {
  const db = await readDb();
  const loan = db.bank.loans.find((l) => l.id === loanId);
  if (!loan) {
    return null;
  }
  const deposit = normalizeLoanDeposit({
    day: input.day ?? "",
    attachment: input.attachment,
    note: input.note ?? "",
    registeredAt: new Date().toISOString(),
  });
  if (!deposit) {
    throw new Error("رکورد واریز معتبر نیست؛ روز واریز را شمسی (۱۴۰۵/۰۹/۰۵) وارد کنید و پیوست را درست انتخاب کنید.");
  }
  if (!db.bank.settings.loanDeposits) db.bank.settings.loanDeposits = {};
  const isEdit = Boolean(db.bank.settings.loanDeposits[loanId]);
  db.bank.settings.loanDeposits[loanId] = deposit;
  addAudit(
    db.bank,
    isEdit ? "ویرایش" : "ثبت",
    "واریز وام",
    loanId,
    `رکورد واریز وام عضو «${loan.memberName}» ${isEdit ? "ویرایش" : "ثبت"} شد (روز واریز ${deposit.day}${deposit.attachment ? `، پیوست ${deposit.attachment.kind === "image" ? "عکس" : "متن"}` : ""}).`,
  );
  await writeDb(db);
  return deposit;
}

export type BankLoanPatch = {
  note?: string;
  status?: BankLoan["status"];
  principal?: number;
  interestAmount?: number;
  interestMode?: BankLoan["interestMode"];
  installmentCount?: number;
  firstDue?: string;
  scheduleMode?: "auto" | "manual";
  manualText?: string;
};

/**
 * جلسهٔ ۱۱۵ — نرمال‌سازی دسته‌ای سررسیدهای شمسی همهٔ وام‌ها (به درخواست کاربر:
 * «تاریخ سررسیدهای دقیق بر اساس تقویم شمسی باشد روز مشخصی از ماه»). وام‌های قدیمی
 * با گامِ میلادیِ قبلی ساخته شده بودند و روز سررسیدشان هر ماه یک تا دو روز جلو
 * می‌رفت (۹ مهر → ۱۰ آبان → ۱۱ دی). این تابع برای هر وام غیرلغوشده فقط روزِ قسط‌های
 * پرداخت‌نشده را روی روزِ لنگر شمسی وام (روزِ قسط اول) با normalizeLoanSchedule
 * می‌گذارد؛ سال/ماه شمسی و مبالغ و شمارهٔ قسط و اقساط پرداخت‌شده دست‌نخورده‌اند.
 * idempotent است — اجرای دوم صفر تغییر می‌دهد. یک رکورد audit می‌گذارد.
 */
export async function normalizeBankLoanSchedules(): Promise<{
  loansChecked: number;
  loansChanged: number;
  installmentsChanged: number;
  details: {
    loanId: string;
    memberName: string;
    changes: { number: number; from: string; to: string }[];
  }[];
}> {
  const db = await readDb();
  const details: {
    loanId: string;
    memberName: string;
    changes: { number: number; from: string; to: string }[];
  }[] = [];
  let loansChanged = 0;
  let installmentsChanged = 0;
  const loansChecked = db.bank.loans.length;
  for (let i = 0; i < db.bank.loans.length; i++) {
    const loan = db.bank.loans[i];
    // لغوشده آینده‌ای ندارد؛ تسویه‌شده همهٔ اقساطش پرداخت‌شده است (طبیعتاً صفر تغییر)
    if (loan.status === "cancelled") continue;
    const res = normalizeLoanSchedule(loan);
    if (!res) continue;
    db.bank.loans[i] = { ...loan, schedule: res.schedule };
    loansChanged += 1;
    installmentsChanged += res.changes.length;
    details.push({ loanId: loan.id, memberName: loan.memberName, changes: res.changes });
  }
  if (loansChanged > 0) {
    addAudit(
      db.bank,
      "ویرایش",
      "وام",
      "",
      `نرمال‌سازی سررسید شمسی: روزِ ${installmentsChanged} قسطِ پرداخت‌نشده در ${loansChanged} وام روی روزِ لنگر شمسی هر وام به‌روز شد (مبالغ و اقساط پرداخت‌شده دست‌نخورده).`,
    );
    await writeDb(db);
  }
  return { loansChecked, loansChanged, installmentsChanged, details };
}

export async function updateBankLoan(
  id: string,
  patch: BankLoanPatch,
): Promise<BankLoan | null> {
  const db = await readDb();
  const index = db.bank.loans.findIndex((l) => l.id === id);
  if (index === -1) {
    return null;
  }
  const prev = db.bank.loans[index];
  const next: BankLoan = { ...prev };
  if (patch.note !== undefined) next.note = patch.note.trim();
  if (patch.status !== undefined) next.status = patch.status;
  const hasFinancial =
    patch.principal !== undefined ||
    patch.interestAmount !== undefined ||
    patch.interestMode !== undefined ||
    patch.installmentCount !== undefined ||
    patch.firstDue !== undefined;
  if (hasFinancial) {
    const principal = patch.principal ?? prev.principal;
    const interestAmount = patch.interestAmount ?? prev.interestAmount;
    const interestMode = patch.interestMode ?? prev.interestMode;
    const installmentCount = patch.installmentCount ?? prev.installmentCount;
    // تاریخ اولین قسط: اگر داده نشد از جدول اقساط فعلی وام استخراج می‌شود
    let firstDue = patch.firstDue ?? "";
    if (!firstDue) {
      const first = prev.schedule[0]?.dueAt ? new Date(prev.schedule[0].dueAt) : new Date();
      const p = jalaliParts(first);
      firstDue = `${p.year}/${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}`;
    }
    const { totalAmount, disbursedAmount } = loanTotals(principal, interestAmount, interestMode);
    const schedule = makeSchedule({
      total: totalAmount,
      months: installmentCount,
      firstDue,
      mode: patch.scheduleMode ?? "auto",
      manualText: patch.manualText,
    });
    next.principal = principal;
    next.interestAmount = interestAmount;
    next.interestMode = interestMode;
    next.installmentCount = installmentCount;
    next.totalAmount = totalAmount;
    next.disbursedAmount = disbursedAmount;
    next.schedule = schedule;
  }
  if (JSON.stringify(next) === JSON.stringify(prev)) {
    return next;
  }
  db.bank.loans[index] = next;
  addAudit(
    db.bank,
    "ویرایش",
    "وام",
    id,
    `وام عضو «${next.memberName}» ویرایش شد (کل بازپرداخت فعلی ${faAmount(next.totalAmount)} تومان).`,
  );
  await writeDb(db);
  return next;
}

export async function deleteBankLoan(id: string): Promise<BankLoan | null> {
  const db = await readDb();
  const index = db.bank.loans.findIndex((l) => l.id === id);
  if (index === -1) {
    return null;
  }
  const [removed] = db.bank.loans.splice(index, 1);
  // جلسه ۸۲ — رکورد واریز وام حذف‌شده هم پاک می‌شود تا تنظیمات انباشته نشود
  if (db.bank.settings.loanDeposits && db.bank.settings.loanDeposits[id]) {
    delete db.bank.settings.loanDeposits[id];
  }
  addAudit(
    db.bank,
    "حذف",
    "وام",
    id,
    `وام ${faAmount(removed.principal)} تومانی عضو «${removed.memberName}» حذف شد.`,
  );
  await writeDb(db);
  return removed;
}

/** سقف متن رسید/پیوست متنی — متن تا ۴۰۰۰ نویسه پذیرفته می‌شود (جلسه ۸۲) */
export const RECEIPT_TEXT_MAX_CHARS = 4000;

function assertReceiptText(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return;
  if (trimmed.length > RECEIPT_TEXT_MAX_CHARS) {
    throw new Error("متن رسید خیلی طولانی است (حداکثر ۴۰۰۰ نویسه).");
  }
}

export async function addBankLoanPayment(
  loanId: string,
  input: { amount: number; paidAt: string; note?: string; receipt?: string; receiptText?: string },
): Promise<{ payment: BankLoanPayment; loan: BankLoan } | null> {
  const db = await readDb();
  const loan = db.bank.loans.find((l) => l.id === loanId);
  if (!loan) {
    return null;
  }
  // جلسه ۷۹ — رسید عکس‌دار اختیاری برای پرداخت مستقیم مدیر (همان قواعد رسید درخواست‌ها)
  if (input.receipt) {
    assertReceipt(input.receipt);
  }
  // جلسه ۸۲ — پیوست متنی اختیاری؛ عکس و متن می‌توانند هم‌زمان یا جدا باشند
  if (input.receiptText) {
    assertReceiptText(input.receiptText);
  }
  const payment: BankLoanPayment = {
    id: bankUid(),
    amount: input.amount,
    paidAt: input.paidAt,
    note: input.note?.trim() ?? "",
    ...(input.receipt ? { receipt: input.receipt } : {}),
    ...(input.receiptText ? { receiptText: input.receiptText.trim() } : {}),
  };
  loan.payments.push(payment);
  const remaining = loanRemaining(loan);
  if (remaining === 0 && loan.status === "active") {
    loan.status = "paid";
  }
  addAudit(
    db.bank,
    "ثبت",
    "پرداخت",
    payment.id,
    `پرداخت ${faAmount(input.amount)} تومانی برای وام عضو «${loan.memberName}» ثبت شد (مانده ${faAmount(remaining)} تومان).`,
  );
  await writeDb(db);
  return { payment, loan };
}

export async function deleteBankLoanPayment(
  loanId: string,
  paymentId: string,
): Promise<{ payment: BankLoanPayment; loan: BankLoan } | null> {
  const db = await readDb();
  const loan = db.bank.loans.find((l) => l.id === loanId);
  if (!loan) {
    return null;
  }
  const index = loan.payments.findIndex((p) => p.id === paymentId);
  if (index === -1) {
    return null;
  }
  const [removed] = loan.payments.splice(index, 1);
  if (loan.status === "paid" && loanRemaining(loan) > 0) {
    loan.status = "active";
  }
  addAudit(
    db.bank,
    "حذف",
    "پرداخت",
    paymentId,
    `پرداخت ${faAmount(removed.amount)} تومانی وام عضو «${loan.memberName}» حذف شد (مانده ${faAmount(loanRemaining(loan))} تومان).`,
  );
  await writeDb(db);
  return { payment: removed, loan };
}

// ---------- فم بانک: تسویه اعضا و تنظیمات ----------

/** ثبت یا ویرایش تسویه عضو؛ net = claim − debt */
export async function settleBankMember(
  id: string,
  input: { claim: number; debt: number },
): Promise<BankMember | null> {
  const db = await readDb();
  const member = db.bank.members.find((m) => m.id === id);
  if (!member) {
    return null;
  }
  const wasSettled = member.settled;
  member.settled = true;
  member.settledAt = new Date().toISOString();
  member.settlementClaim = input.claim;
  member.settlementDebt = input.debt;
  member.settlementNet = input.claim - input.debt;
  addAudit(
    db.bank,
    wasSettled ? "ویرایش" : "ثبت",
    "تسویه",
    member.id,
    `${wasSettled ? "ویرایش" : "ثبت"} تسویه عضو «${member.name}» — طلب ${faAmount(input.claim)}، بدهی ${faAmount(input.debt)}، خالص ${faAmount(input.claim - input.debt)} تومان.`,
  );
  await writeDb(db);
  return member;
}

/** لغو وضعیت تسویه عضو؛ false یعنی تسویه‌ای برای لغو وجود ندارد */
export async function unsettleBankMember(
  id: string,
): Promise<BankMember | false | null> {
  const db = await readDb();
  const member = db.bank.members.find((m) => m.id === id);
  if (!member) {
    return null;
  }
  if (!member.settled) {
    return false;
  }
  member.settled = false;
  member.settledAt = null;
  member.settlementClaim = null;
  member.settlementDebt = null;
  member.settlementNet = null;
  addAudit(
    db.bank,
    "لغو تسویه",
    "تسویه",
    member.id,
    `وضعیت تسویه عضو «${member.name}» لغو شد.`,
  );
  await writeDb(db);
  return member;
}

export type BankSettingsPatch = {
  amountPerShare?: number;
  depositTitles?: string[];
  duplicateWarning?: boolean;
  depositAccounts?: { primary: DepositAccount; alternate: DepositAccount };
  /** جلسهٔ ۸۶ — متن‌های تبریکی خانه و بالای خدمات (undefined = بدون تغییر) */
  homeNotice?: string;
  servicesNotice?: string;
};

export async function updateBankSettings(
  patch: BankSettingsPatch,
): Promise<BankSettings> {
  const db = await readDb();
  const settings = db.bank.settings;
  if (patch.amountPerShare !== undefined) {
    settings.amountPerShare = patch.amountPerShare;
  }
  if (patch.depositTitles !== undefined) {
    settings.depositTitles = patch.depositTitles;
  }
  if (patch.duplicateWarning !== undefined) {
    settings.duplicateWarning = patch.duplicateWarning;
  }
  if (patch.depositAccounts !== undefined) {
    settings.depositAccounts = normalizeDepositAccounts(patch.depositAccounts);
  }
  // جلسهٔ ۸۶ — متن‌های خانه/خدمات: متن خالی یعنی حذف نمایش
  if (patch.homeNotice !== undefined) {
    settings.homeNotice = patch.homeNotice.trim().slice(0, 1000);
  }
  if (patch.servicesNotice !== undefined) {
    settings.servicesNotice = patch.servicesNotice.trim().slice(0, 1000);
  }
  await writeDb(db);
  return settings;
}

/**
 * ثبت یک رکورد سوابق دستی برای عضو — توسط مدیر (جلسه ۷۹).
 * رکوردها در jsonb تنظیمات (memberHistory) نگهداری می‌شوند؛ بدون تغییر اسکیمای Supabase.
 */
export async function addMemberHistoryEntry(
  memberId: string,
  input: {
    at: string;
    category: BankMemberHistoryEntry["category"];
    title: string;
    amount?: number | null;
    note?: string;
  },
): Promise<BankMemberHistoryEntry> {
  const db = await readDb();
  const member = db.bank.members.find((m) => m.id === memberId);
  if (!member) {
    throw new Error("عضو مورد نظر پیدا نشد.");
  }
  const at = input.at.trim();
  if (!at) {
    throw new Error("تاریخ رخداد لازم است.");
  }
  const title = input.title.trim();
  if (!title) {
    throw new Error("عنوان رکورد سوابق لازم است.");
  }
  const amount =
    input.amount === undefined || input.amount === null
      ? null
      : Number(input.amount);
  if (amount !== null && (!Number.isFinite(amount) || amount <= 0)) {
    throw new Error("مبلغ رکورد سوابق باید عددی بزرگ‌تر از صفر باشد یا خالی بماند.");
  }
  if (!db.bank.settings.memberHistory) db.bank.settings.memberHistory = {};
  const list = db.bank.settings.memberHistory[memberId] ?? [];
  const entry: BankMemberHistoryEntry = {
    id: bankUid(),
    at,
    category: input.category,
    title,
    amount,
    note: (input.note ?? "").trim().slice(0, 500),
    createdAt: new Date().toISOString(),
  };
  // جدیدترین در ابتدای فهرست هر عضو
  list.unshift(entry);
  db.bank.settings.memberHistory[memberId] = list;
  addAudit(
    db.bank,
    "ثبت",
    "سوابق",
    entry.id,
    `رکورد سوابق «${entry.title}» برای عضو «${member.name}» ثبت شد.`,
  );
  await writeDb(db);
  return entry;
}

/** حذف یک رکورد سوابق عضو — توسط مدیر (جلسه ۷۹) */
export async function deleteMemberHistoryEntry(
  memberId: string,
  entryId: string,
): Promise<boolean> {
  const db = await readDb();
  const member = db.bank.members.find((m) => m.id === memberId);
  const list = db.bank.settings.memberHistory?.[memberId] ?? [];
  const index = list.findIndex((e) => e.id === entryId);
  if (!member || index === -1) {
    return false;
  }
  const [removed] = list.splice(index, 1);
  if (list.length === 0) {
    delete db.bank.settings.memberHistory[memberId];
  }
  addAudit(
    db.bank,
    "حذف",
    "سوابق",
    entryId,
    `رکورد سوابق «${removed.title}» عضو «${member.name}» حذف شد.`,
  );
  await writeDb(db);
  return true;
}

/** بازیابی کامل داده بانک از فایل پشتیبان (استپ ۱۸) — ورودی باید از قبل با
 *  اعتبارسنجی route پشتیبان پاس شده باشد؛ یک رکورد audit «بازیابی پشتیبان» ثبت می‌شود */
export async function restoreBank(input: BankDatabase): Promise<BankDatabase> {
  const db = await readDb();
  db.bank = { ...input };
  // پشتیبان‌های قدیمی فیلد memberHistory (جلسه ۷۹) را ندارند — پیش‌فرض امن
  if (!db.bank.settings.memberHistory) db.bank.settings.memberHistory = {};
  // پشتیبان‌های قدیمی فیلد loanDeposits (جلسه ۸۲) را ندارند — پیش‌فرض امن
  if (!db.bank.settings.loanDeposits) db.bank.settings.loanDeposits = {};
  addAudit(
    db.bank,
    "بازیابی پشتیبان",
    "بانک",
    "backup",
    `داده بانک از فایل پشتیبان بازیابی شد (${input.members.length} عضو، ${input.deposits.length} واریزی، ${input.loans.length} وام).`,
  );
  await writeDb(db);
  return db.bank;
}

// ---------- کاربران و نشست‌ها (دو لایه شدن اپ) ----------

export type UserRole = "admin" | "member";

/**
 * جلسهٔ ۸۴ — چرخهٔ ثبت‌نام عمومی: وضعیت درخواست ثبت‌نام هر کاربر.
 * عمداً فیلد User نیست: ستون‌های جدول users در Supabase ثابت‌اند (بدون DDL)،
 * پس مثل الگوی مارکرهای jsonb پروژه، نقشهٔ وضعیت‌ها در تنظیمات پک می‌شود
 * (REGISTRATIONS_MARKER) و هر دو بک‌اند فایل و Supabase یکسان کار می‌کنند.
 */
export type RegistrationStatus = "pending" | "approved" | "rejected";

export type RegistrationRequestState = {
  status: RegistrationStatus;
  /** زمان بررسی توسط ادمین — null یعنی هنوز در انتظار است */
  reviewedAt: string | null;
  /** جلسهٔ ۹۳ — جنسیتِ اعلام‌شده در فرم ثبت‌نام؛ در ساخت خودکار رکورد عضو استفاده می‌شود */
  gender?: "male" | "female";
};

/** ردیف فهرست ثبت‌نام‌ها برای پنل ادمین — join نقشهٔ وضعیت با جدول کاربران */
export type RegistrationEntry = {
  userId: string;
  username: string;
  fullName: string;
  phone: string;
  /** زمان ثبت‌نام (= createdAt کاربر) */
  requestedAt: string;
  status: RegistrationStatus;
  reviewedAt: string | null;
};

export type User = {
  id: string;
  username: string;
  passwordHash: string;
  salt: string;
  role: UserRole;
  fullName: string;
  phone: string;
  /** اتصال کاربر به عضو بانک در بخش فم بانک (برای فیلتر داده عضو عادی) */
  memberId: string | null;
  active: boolean;
  /** اگر false باشد، ورود با رمز عبور برای این کاربر بسته است (فقط ادمین می‌تواند بازش کند) */
  passwordLoginEnabled: boolean;
  createdAt: string;
  updatedAt: string;
};

export type PublicUser = Omit<User, "passwordHash" | "salt">;

export type Session = {
  id: string;
  userId: string;
  expiresAt: string;
};

const DEFAULT_ADMIN_ID = "user-admin-default";
/** نام کاربری ادمین اصلی — برای منطق ورود بدون رمز موقت در route ورود */
export const ADMIN_USERNAME = "admin";
const DEFAULT_ADMIN_PASSWORD = "Admin@12345";
const DEFAULT_ADMIN_SALT = "mostafa-default-admin-salt-v1";

/**
 * ادمین پیش‌فرض: اگر هیچ ادمین فعالی نبود (از جمله بار اول با users خالی)،
 * خودکار ساخته می‌شود تا اولین ورود ممکن باشد. id/salt ثابت‌اند تا نشست‌های
 * ساخته‌شده در فراخوانی‌های بعدی هم معتبر بمانند. رمز پیش‌فرض باید بعد از
 * اولین ورود عوض شود.
 */
function ensureDefaultAdmin(db: Database) {
  if (db.users.some((u) => u.role === "admin" && u.active)) return;
  db.users = db.users.filter((u) => u.id !== DEFAULT_ADMIN_ID);
  db.users.unshift({
    id: DEFAULT_ADMIN_ID,
    username: ADMIN_USERNAME,
    passwordHash: scryptSync(DEFAULT_ADMIN_PASSWORD, DEFAULT_ADMIN_SALT, 64).toString("hex"),
    salt: DEFAULT_ADMIN_SALT,
    role: "admin",
    fullName: "مدیر سیستم",
    phone: "",
    memberId: null,
    active: true,
    passwordLoginEnabled: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  });
}

/** هش رمز با scryptSync خود Node؛ اگر salt داده نشود salt جدید ساخته می‌شود */
export function hashPassword(password: string, salt?: string): { hash: string; salt: string } {
  const useSalt = salt ?? randomBytes(16).toString("hex");
  return {
    hash: scryptSync(password, useSalt, 64).toString("hex"),
    salt: useSalt,
  };
}

/** بررسی درستی رمز در برابر hash ذخیره‌شده (مقایسه زمان‌ثابت) */
export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  try {
    const candidate = scryptSync(password, salt, 64);
    const stored = Buffer.from(expectedHash, "hex");
    return candidate.length === stored.length && timingSafeEqual(candidate, stored);
  } catch {
    return false;
  }
}

/** حذف hash و salt برای خروجی API */
export function sanitizeUser(user: User): PublicUser {
  const next = { ...user } as Record<string, unknown>;
  delete next.passwordHash;
  delete next.salt;
  return next as PublicUser;
}

export const SESSION_TTL_DAYS = 7;

const TOKEN_VERSION = "v1";
const TOKEN_PEPPER = "mostafa-session-v1";

/**
 * نشست بدون حالت (stateless): اطلاعات نشست در خود کوکی امضاشده زندگی می‌کند و
 * هیچ چیزی روی دیسک نوشته نمی‌شود. روی Vercel هم وقتی instance عوض می‌شود و
 * /tmp خالی می‌شود، کوکی معتبر می‌ماند (رفع بیرون‌پریدن به /login).
 * کلید امضا از هش رمزِ همان کاربر ساخته می‌شود؛ پس تغییر رمز همه توکن‌های
 * قبلی آن کاربر را باطل می‌کند و ساخت توکن بدون دانستن رمز ممکن نیست.
 */
function sessionKey(user: User): Buffer {
  return createHash("sha256")
    .update(`${user.salt}:${user.passwordHash}:${TOKEN_PEPPER}`)
    .digest();
}

/** ساخت توکن نشست: uid + تاریخ انقضا + امضای HMAC */
export function createSessionToken(
  user: User,
  ttlDays = SESSION_TTL_DAYS,
): { token: string; maxAgeSeconds: number } {
  const maxAgeSeconds = Math.round(ttlDays * 24 * 60 * 60);
  const exp = Math.floor(Date.now() / 1000) + maxAgeSeconds;
  const payload = Buffer.from(JSON.stringify({ uid: user.id, exp }), "utf8").toString("base64url");
  const sig = createHmac("sha256", sessionKey(user))
    .update(`${TOKEN_VERSION}.${payload}`)
    .digest("base64url");
  return { token: `${TOKEN_VERSION}.${payload}.${sig}`, maxAgeSeconds };
}

/** خواندن کاربر معتبر از توکن کوکی؛ توکن بد/منقضی یا کاربر ناموجود/غیرفعال = null */
export async function getSessionUser(sessionId: string | undefined): Promise<User | null> {
  if (!sessionId) return null;
  const parts = sessionId.split(".");
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION) return null;
  const [, payload, sig] = parts;
  let parsed: { uid?: unknown; exp?: unknown };
  try {
    parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      uid?: unknown;
      exp?: unknown;
    };
  } catch {
    return null;
  }
  const uid = typeof parsed.uid === "string" ? parsed.uid : "";
  if (!uid) return null;
  const db = await readDb();
  const user = db.users.find((u) => u.id === uid);
  // کاربر غیرفعال یا با «ورود با رمز» بسته → نشست بلافاصله باطل می‌شود
  if (!user || !user.active || !user.passwordLoginEnabled) return null;
  const expected = createHmac("sha256", sessionKey(user))
    .update(`${TOKEN_VERSION}.${payload}`)
    .digest("base64url");
  const given = Buffer.from(sig);
  const want = Buffer.from(expected);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  const exp = typeof parsed.exp === "number" ? parsed.exp : 0;
  if (!Number.isFinite(exp) || exp <= Math.floor(Date.now() / 1000)) return null;
  return user;
}

export async function findUserByUsername(username: string): Promise<User | null> {
  const db = await readDb();
  const wanted = username.trim();
  return db.users.find((u) => u.username === wanted) ?? null;
}

/**
 * جلسهٔ ۹۰ — وضعیت ثبت‌نام عمومی برای نمایش در پایین صفحهٔ ورود (بدون احراز هویت):
 * فقط خودِ وضعیت برگردانده می‌شود (pending/approved/rejected) و هیچ دادهٔ دیگری
 * نه؛ برای کاربر ناموجود یا حسابی که از چرخهٔ ثبت‌نام عمومی نیامده (مثل حساب
 * دستی ادمین) null برمی‌گردد تا API فقط «unknown» بگوید. تطبیق نام کاربری
 * بی‌حساس به بزرگی/کوچکی حروف است تا تایپ عضو رد نشود.
 */
export async function getRegistrationStatusByUsername(
  username: string,
): Promise<RegistrationStatus | null> {
  const wanted = username.trim().toLowerCase();
  if (!wanted) return null;
  const db = await readDb();
  const user = db.users.find((u) => u.username.toLowerCase() === wanted);
  if (!user) return null;
  return db.bank.settings.registrationRequests?.[user.id]?.status ?? null;
}

/** اعتبارسنجی نام کاربری: حداقل ۳ نویسه انگلیسی/عدد/نقطه/خط تیره/زیرخط */
function assertUsername(username: string): string {
  const wanted = username.trim();
  if (wanted.length < 3) {
    throw new Error("نام کاربری باید حداقل ۳ نویسه باشد.");
  }
  if (!/^[A-Za-z0-9._-]+$/.test(wanted)) {
    throw new Error(
      "نام کاربری فقط می‌تواند شامل حروف انگلیسی، عدد، نقطه، خط تیره و زیرخط باشد.",
    );
  }
  return wanted;
}

/**
 * ثبت‌نام خودکار کاربر جدید (ثبت‌نام از صفحه عمومی): نقش عضو، حساب پیش‌فرض
 * غیرفعال تا ادمین فعالش کند و ورود با رمز مجاز. برگشتن با پیام خطای واضح
 * در صورت تکراری بودن نام کاربری یا نامعتبر بودن ورودی‌ها.
 */
export async function registerUser(input: {
  username: string;
  password: string;
  fullName?: string;
  phone?: string;
  gender?: unknown;
}): Promise<User> {
  const username = assertUsername(input.username);
  assertNewPassword(input.password);
  const db = await readDb();
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw new Error("این نام کاربری قبلاً ثبت شده است.");
  }
  const { hash, salt } = hashPassword(input.password);
  const now = new Date().toISOString();
  const user: User = {
    id: bankUid(),
    username,
    passwordHash: hash,
    salt,
    role: "member",
    fullName: input.fullName?.trim() ?? "",
    phone: input.phone?.trim() ?? "",
    memberId: null,
    active: false,
    passwordLoginEnabled: true,
    createdAt: now,
    updatedAt: now,
  };
  db.users.push(user);
  // جلسهٔ ۸۴ — ثبت‌نام از صفحهٔ عمومی = درخواست در انتظار تأیید/رد ادمین
  if (!db.bank.settings.registrationRequests) {
    db.bank.settings.registrationRequests = {};
  }
  db.bank.settings.registrationRequests[user.id] = {
    status: "pending",
    reviewedAt: null,
    // جلسهٔ ۹۳ — جنسیت اعلام‌شده در فرم ثبت‌نام (برای ساخت خودکار رکورد عضو هنگام تایید)
    gender: input.gender === "female" ? "female" : input.gender === "male" ? "male" : undefined,
  };
  await writeDb(db);
  return user;
}

/** رمز موقت امن ۱۲ نویسه‌ای بدون نویسه‌های گیج‌کننده (0/O/1/l) برای ریست توسط ادمین */
export function generateTempPassword(): string {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%&*";
  const bytes = randomBytes(12);
  return Array.from(bytes, (b) => chars[b % chars.length]).join("");
}

// ---------- مدیریت کاربران (فقط ادمین) ----------

export type UserPatch = {
  fullName?: string;
  phone?: string;
  role?: UserRole;
  active?: boolean;
  /** روشن/خاموش کردن «ورود با رمز عبور» کاربر توسط ادمین */
  passwordLoginEnabled?: boolean;
  memberId?: string | null;
  password?: string;
};

function assertRole(role: unknown): UserRole {
  if (role === "admin" || role === "member") return role;
  throw new Error("نقش کاربر فقط می‌تواند admin یا member باشد.");
}

function assertMemberExists(bank: BankDatabase, memberId: string | null | undefined) {
  if (memberId === null || memberId === undefined || memberId === "") return null;
  const member = bank.members.find((m) => m.id === memberId);
  if (!member) {
    throw new Error("عضو بانک انتخاب‌شده پیدا نشد.");
  }
  return member.id;
}

function assertNewPassword(password: string): string {
  if (typeof password !== "string" || password.length < 6) {
    throw new Error("رمز عبور باید حداقل ۶ نویسه باشد.");
  }
  return password;
}

/**
 * جلسهٔ ۹۲ (درخواست کاربر — «اگر کاربری درخواست ثبت‌نام داد و پذیرفته شد دیگر جز
 * اعضا می‌شود») — ساخت خودکار رکورد عضو بانک برای کاربرِ عضوِ فعالِ بدون رکورد معتبر
 * و وصل کردن آن با memberId. نام از fullName (یا username)، تلفن از پروفایل کاربر و
 * سهم اولیه ۱ است؛ جنسیت از genderHint یا فیلد جنسیتِ فرم ثبت‌نام (جلسهٔ ۹۳، در
 * درخواست ثبت‌نام ذخیره می‌شود) گرفته می‌شود و در نهایت «مرد»؛ ادمین می‌تواند در
 * وصل باشد، کاری نمی‌کند (null برمی‌گرداند).
 *
 * جلسهٔ ۱۱۸ (هشدار کاربر: «کاربر تکراری درست نکن») — پیش از ساخت رکورد تازه، اگر
 * عضوی با همین نام از قبل در بانک هست و به کاربرِ عضوِ فعالِ دیگری وصل نیست، کاربر
 * به همان عضوِ موجود وصل می‌شود و رکورد تکراری ساخته نمی‌شود (برگشتِ
 * { member, created: false }). وگرنه همان رفتار پیشین: رکورد تازه با سهم اولیه ۱.
 */
function ensureMemberRecordForUser(
  db: Database,
  user: User,
  source: string,
  /** جلسهٔ ۹۳ — جنسیتِ صریح (از فرم ثبت‌نام/ساخت کاربر)؛ در نبودش از درخواست ثبت‌نام خوانده می‌شود */
  genderHint?: "male" | "female",
): { member: BankMember; created: boolean } | null {
  if (user.role !== "member" || !user.active) return null;
  const linked = user.memberId
    ? db.bank.members.find((m) => m.id === user.memberId)
    : undefined;
  if (linked) return null;
  // جلسهٔ ۱۱۸ — هم‌نام‌یابی: عضوِ موجودِ هم‌نامِ آزاد (بدون اکانتِ عضوِ فعالِ دیگر)
  // فقط وقتی انتخاب می‌شود که دقیقاً یک نامزد باشد؛ در ابهام (چند نامزد) رکورد تازه
  // ساخته می‌شود تا اشتباهاً دو نفر به یک رکورد وصل نشوند.
  const fullName = user.fullName.trim();
  if (fullName) {
    const taken = new Set(
      db.users
        .filter((u) => u.id !== user.id && u.role === "member" && u.active && u.memberId)
        .map((u) => u.memberId),
    );
    const matches = db.bank.members.filter(
      (m) => m.name.trim() === fullName && !taken.has(m.id),
    );
    if (matches.length === 1) {
      const existing = matches[0];
      user.memberId = existing.id;
      addAudit(
        db.bank,
        "ثبت",
        "عضو",
        existing.id,
        `کاربر «${user.username}» به عضوِ موجود «${existing.name}» وصل شد (${source})؛ از ساخته‌شدن رکورد تکراری جلوگیری شد.`,
      );
      return { member: existing, created: false };
    }
  }
  const gender =
    genderHint ?? db.bank.settings.registrationRequests?.[user.id]?.gender ?? "male";
  const member: BankMember = {
    id: bankUid(),
    name: user.fullName.trim() || user.username,
    shares: 1,
    phone: user.phone.trim(),
    gender: gender === "female" ? "female" : "male",
    note: `${source} (${user.username})`,
    totalDeposited: 0,
    settled: false,
    settledAt: null,
    settlementClaim: null,
    settlementDebt: null,
    settlementNet: null,
    createdAt: new Date().toISOString(),
  };
  db.bank.members.unshift(member);
  addAudit(
    db.bank,
    "ثبت",
    "عضو",
    member.id,
    `عضو «${member.name}» از ${source} ساخته و به کاربر «${user.username}» وصل شد.`,
  );
  user.memberId = member.id;
  return { member, created: true };
}

export async function listUsers(): Promise<User[]> {
  const db = await readDb();
  return db.users;
}

export async function createUser(input: {
  username: string;
  password: string;
  fullName?: string;
  phone?: string;
  role?: unknown;
  memberId?: string | null;
  /** جلسهٔ ۹۳ — جنسیت رکورد عضوِ خودکار وقتی ادمین عضوی انتخاب نکرده باشد */
  gender?: unknown;
}): Promise<User> {
  const username = assertUsername(input.username);
  assertNewPassword(input.password);
  const role = assertRole(input.role);
  const genderHint =
    input.gender === "female" ? "female" : input.gender === "male" ? "male" : undefined;
  const db = await readDb();
  if (db.users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
    throw new Error("این نام کاربری قبلاً ثبت شده است.");
  }
  const explicitMemberId = assertMemberExists(db.bank, input.memberId);
  const { hash, salt } = hashPassword(input.password);
  const now = new Date().toISOString();
  const user: User = {
    id: bankUid(),
    username,
    passwordHash: hash,
    salt,
    role,
    fullName: input.fullName?.trim() ?? "",
    phone: input.phone?.trim() ?? "",
    memberId: null,
    active: true,
    passwordLoginEnabled: true,
    createdAt: now,
    updatedAt: now,
  };
  // جلسهٔ ۹۲ (درخواست کاربر) — کاربرِ عضوِ فعالِ بدون عضوِ انتخابی، خودکار رکورد عضو
  // می‌گیرد تا در بخش «اعضا» دیده شود و شمارش اعضا با کاربرانِ عضو یکی بماند.
  if (role === "member") {
    if (explicitMemberId) {
      user.memberId = explicitMemberId;
    } else {
      ensureMemberRecordForUser(db, user, "ساخت کاربر توسط ادمین", genderHint);
    }
  }
  // (جلسهٔ ۱۱۸ — در صورت هم‌نام‌بودن با عضوِ موجود، ensureMemberRecordForUser خودش
  // کاربر را به همان وصل می‌کند و رکورد تکراری ساخته نمی‌شود.)
  db.users.push(user);
  await writeDb(db);
  return user;
}

/** تعداد ادمین‌های فعال فعلی — برای جلوگیری از قفل شدن سیستم */
function countActiveAdmins(db: Database): number {
  return db.users.filter((u) => u.role === "admin" && u.active).length;
}

/**
 * ویرایش کاربر توسط ادمین. callerId برای جلوگیری از اینکه ادمین حساب خودش را
 * غیرفعال کند یا «ورود با رمز» خودش را ببندد؛ حداقل یک ادمین فعال همیشه می‌ماند.
 */
export async function updateUser(
  id: string,
  patch: UserPatch,
  callerId?: string,
): Promise<User | null> {
  const db = await readDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) return null;
  if (callerId && callerId === id) {
    if (patch.active === false) {
      throw new Error("نمی‌توانید حساب خودتان را غیرفعال کنید.");
    }
    if (patch.passwordLoginEnabled === false) {
      throw new Error("نمی‌توانید ورود با رمز عبور حساب خودتان را غیرفعال کنید.");
    }
  }
  const nextRole = patch.role !== undefined ? assertRole(patch.role) : user.role;
  const nextActive = patch.active !== undefined ? patch.active : user.active;
  if (
    user.role === "admin" &&
    user.active &&
    (nextRole !== "admin" || !nextActive) &&
    countActiveAdmins(db) <= 1
  ) {
    throw new Error("آخرین ادمین فعال را نمی‌توان غیرفعال یا عضو کرد؛ ابتدا یک ادمین دیگر بسازید.");
  }
  const memberId =
    patch.memberId !== undefined ? assertMemberExists(db.bank, patch.memberId) : user.memberId;
  if (patch.password !== undefined) {
    assertNewPassword(patch.password);
    const { hash, salt } = hashPassword(patch.password);
    user.passwordHash = hash;
    user.salt = salt;
  }
  if (patch.fullName !== undefined) user.fullName = patch.fullName.trim();
  if (patch.phone !== undefined) user.phone = patch.phone.trim();
  user.role = nextRole;
  user.active = nextActive;
  user.memberId = user.role === "member" ? memberId : null;
  if (patch.passwordLoginEnabled !== undefined) {
    user.passwordLoginEnabled = patch.passwordLoginEnabled;
  }
  user.updatedAt = new Date().toISOString();
  await writeDb(db);
  return user;
}

/**
 * فعال/غیرفعال کردن حساب کاربر توسط ادمین. ادمین نمی‌تواند خودش را غیرفعال کند
 * و آخرین ادمین فعال هم همیشه باقی می‌ماند. با غیرفعال شدن، همه نشست‌های فعال
 * کاربر بلافاصله باطل می‌شوند (getSessionUser وضعیت لحظه‌ای کاربر را می‌بیند).
 */
export async function setUserActive(
  id: string,
  active: boolean,
  callerId?: string,
): Promise<User> {
  const db = await readDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) throw new Error("کاربر پیدا نشد.");
  if (!active) {
    if (callerId && callerId === id) {
      throw new Error("نمی‌توانید حساب خودتان را غیرفعال کنید.");
    }
    if (
      user.role === "admin" &&
      user.active &&
      countActiveAdmins(db) <= 1
    ) {
      throw new Error("آخرین ادمین فعال را نمی‌توان غیرفعال کرد؛ ابتدا یک ادمین دیگر بسازید.");
    }
  }
  if (user.active !== active) {
    user.active = active;
    user.updatedAt = new Date().toISOString();
    await writeDb(db);
  }
  return user;
}

// ---------- چرخهٔ ثبت‌نام عمومی (جلسهٔ ۸۴ — تایید/رد درخواست‌ها توسط ادمین) ----------

/** وضعیت درخواست ثبت‌نام یک کاربر — null یعنی خارج از چرخهٔ ثبت‌نام عمومی است */
export async function getRegistrationState(
  userId: string,
): Promise<RegistrationRequestState | null> {
  const db = await readDb();
  return db.bank.settings.registrationRequests?.[userId] ?? null;
}

/** فهرست درخواست‌های ثبت‌نام برای پنل ادمین — در انتظار + بررسی‌شده‌ها (جدیدترین اول) */
export async function listRegistrations(): Promise<{
  pending: RegistrationEntry[];
  reviewed: RegistrationEntry[];
}> {
  const db = await readDb();
  const states = db.bank.settings.registrationRequests ?? {};
  const entries: RegistrationEntry[] = [];
  for (const u of db.users) {
    const state = states[u.id];
    if (!state) continue;
    entries.push({
      userId: u.id,
      username: u.username,
      fullName: u.fullName,
      phone: u.phone,
      requestedAt: u.createdAt,
      status: state.status,
      reviewedAt: state.reviewedAt,
    });
  }
  const pending = entries
    .filter((e) => e.status === "pending")
    .sort((a, b) => b.requestedAt.localeCompare(a.requestedAt));
  const reviewed = entries
    .filter((e) => e.status !== "pending" && e.reviewedAt)
    .sort((a, b) => (b.reviewedAt ?? "").localeCompare(a.reviewedAt ?? ""));
  return { pending, reviewed };
}

/**
 * بررسی درخواست ثبت‌نام توسط ادمین: approve → حساب فعال و قابل ورود می‌شود؛
 * reject → حساب غیرفعال می‌ماند و ورود با پیام «رد شده» رد می‌شود.
 * هر درخواست فقط یک‌بار قابل بررسی است (بررسی دوباره خطا می‌دهد).
 */
export async function reviewRegistration(
  userId: string,
  action: "approve" | "reject",
): Promise<{ user: User; createdMember: BankMember | null; linkedExisting: boolean }> {
  const db = await readDb();
  const user = db.users.find((u) => u.id === userId);
  if (!user) throw new Error("کاربر پیدا نشد.");
  if (!db.bank.settings.registrationRequests) {
    db.bank.settings.registrationRequests = {};
  }
  const state = db.bank.settings.registrationRequests[userId];
  if (!state || state.status !== "pending") {
    throw new Error("این درخواست قبلاً بررسی شده است.");
  }
  const now = new Date().toISOString();
  db.bank.settings.registrationRequests[userId] = {
    status: action === "approve" ? "approved" : "rejected",
    reviewedAt: now,
  };
  user.active = action === "approve";
  // جلسهٔ ۹۲ (درخواست کاربر) — تایید ثبت‌نام یعنی عضو شدن: رکورد عضو بانک برای
  // کاربر تأییدشده خودکار ساخته و با memberId وصل می‌شود تا هم در بخش «اعضا» دیده
  // شود هم پنل خودِ عضو (که رکوردش را با memberId می‌بیند) خالی نماند.
  const ensured =
    action === "approve" ? ensureMemberRecordForUser(db, user, "تایید ثبت‌نام عمومی", state.gender) : null;
  user.updatedAt = now;
  await writeDb(db);
  return {
    user,
    createdMember: ensured?.member ?? null,
    // جلسهٔ ۱۱۸ — اگر به عضوِ موجود وصل شد رکورد تازه‌ای ساخته نشده؛ پیام ادمین هم
    // باید همین را بگوید.
    linkedExisting: ensured ? !ensured.created : false,
  };
}

/**
 * جلسهٔ ۹۲ — ترمیم ساختاری داده‌های قدیمی: برای همهٔ کاربرانِ عضوِ فعالِ بدون رکورد
 * عضو معتبر، رکورد عضو بانک ساخته و وصل می‌شود تا شمارش «اعضا» با کاربرانِ عضو یکی
 * شود و پنل عضو هم رکورد خودش را ببیند. جلسهٔ ۱۱۸ — اگر عضوِ هم‌نامِ آزاد از قبل
 * باشد به همان وصل می‌شود و رکورد تکراری ساخته نمی‌شود. Idempotent است و فقط وقتی
 * چیزی ساخته یا وصل شود می‌نویسد؛ توسط GETهای ادمین (مدیریت کاربران و خانه) صدا
 * زده می‌شود.
 */
export async function ensureBankMemberRecords(): Promise<number> {
  const db = await readDb();
  let created = 0;
  for (const user of db.users) {
    if (ensureMemberRecordForUser(db, user, "ترمیم خودکار اعضا")) created += 1;
  }
  if (created > 0) {
    await writeDb(db);
  }
  return created;
}

/**
 * فعال/غیرفعال کردن «ورود با رمز عبور» کاربر توسط ادمین. ادمین نمی‌تواند
 * ورود با رمز خودش را ببندد. با بستن، ورود با رمز فوراً رد می‌شود و نشست‌های
 * فعال کاربر هم بلافاصله باطل می‌شوند (getSessionUser وضعیت لحظه‌ای را می‌بیند).
 */
export async function setPasswordLogin(
  id: string,
  enabled: boolean,
  callerId?: string,
): Promise<User> {
  const db = await readDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) throw new Error("کاربر پیدا نشد.");
  if (!enabled && callerId && callerId === id) {
    throw new Error("نمی‌توانید ورود با رمز عبور حساب خودتان را غیرفعال کنید.");
  }
  if (user.passwordLoginEnabled !== enabled) {
    user.passwordLoginEnabled = enabled;
    user.updatedAt = new Date().toISOString();
    await writeDb(db);
  }
  return user;
}

/**
 * ریست رمز عبور کاربر توسط ادمین: رمز جدید داده‌شده یا در نبود آن رمز موقت
 * تولیدی. تغییر رمز کلید امضای نشست را عوض می‌کند، پس همه نشست‌های قبلی کاربر
 * باطل می‌شوند. اگر رمز موقت تولید شود در خروجی برمی‌گردد تا ادمین به کاربر بدهد.
 */
export async function adminResetPassword(
  id: string,
  newPassword?: string,
): Promise<{ user: User; generated: boolean; tempPassword: string | null }> {
  const db = await readDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) throw new Error("کاربر پیدا نشد.");
  const generated = newPassword === undefined || newPassword === "";
  const password = generated ? generateTempPassword() : assertNewPassword(newPassword);
  const { hash, salt } = hashPassword(password);
  user.passwordHash = hash;
  user.salt = salt;
  user.updatedAt = new Date().toISOString();
  await writeDb(db);
  return { user, generated, tempPassword: generated ? password : null };
}

export async function deleteUser(id: string): Promise<User | null> {
  const db = await readDb();
  const index = db.users.findIndex((u) => u.id === id);
  if (index === -1) return null;
  const [removed] = db.users.splice(index, 1);
  if (removed.role === "admin" && removed.active && countActiveAdmins(db) < 1) {
    // برگرداندن تغییر برای جلوگیری از قفل شدن سیستم
    db.users.splice(index, 0, removed);
    throw new Error("حذف آخرین ادمین مجاز نیست؛ ابتدا یک ادمین دیگر بسازید.");
  }
  db.sessions = db.sessions.filter((s) => s.userId !== id);
  await writeDb(db);
  return removed;
}

// ---------- درخواست‌های عضو (پرداخت با رسید و درخواست تسهیلات) ----------

export type RequestStatus = "pending" | "approved" | "rejected";

export type PaymentRequest = {
  id: string;
  /** share = پرداخت سهام، installment = پرداخت قسط وام */
  kind: "share" | "installment";
  memberId: string;
  userId: string;
  username: string;
  amount: number;
  /**
   * عکس رسید به‌صورت data URL — اختیاری؛ هر فرمت عکس (image/*) پذیرفته می‌شود.
   * اگر عکسی نباشد، توضیح متنی در note الزامی است.
   */
  receipt: string;
  note: string;
  status: RequestStatus;
  loanId?: string;
  installmentNumber?: number;
  createdAt: string;
  reviewedAt?: string;
  reviewNote?: string;
};

export type LoanRequest = {
  id: string;
  memberId: string;
  userId: string;
  username: string;
  amount: number;
  months: number;
  reason: string;
  status: RequestStatus;
  createdAt: string;
  reviewedAt?: string;
  reviewNote?: string;
};

function assertReceipt(receipt: string) {
  // عکس رسید اختیاری است؛ درخواست فقط با توضیح متنی هم قابل ثبت است.
  if (!receipt) return;
  // هر فرمت عکس (image/*) پذیرفته می‌شود — فقط صحت data URL و سقف حجم چک می‌شود.
  if (!receipt.startsWith("data:image/")) {
    throw new Error("فرمت عکس رسید معتبر نیست؛ فقط فایل عکس قابل بارگذاری است.");
  }
  if (receipt.length > RECEIPT_MAX_CHARS) {
    throw new Error("حجم عکس رسید باید کمتر از حدود ۲ مگابایت باشد.");
  }
}

async function assertMemberAccount(user: User): Promise<string> {
  const db = await readDb();
  const memberId = user.memberId;
  if (!memberId || !db.bank.members.some((m) => m.id === memberId)) {
    throw new Error("حساب شما به عضوی از بانک متصل نیست؛ با مدیر تماس بگیرید.");
  }
  return memberId;
}

export async function createPaymentRequest(input: {
  kind: "share" | "installment";
  user: User;
  amount: number;
  receipt: string;
  note?: string;
  loanId?: string;
  installmentNumber?: number;
}): Promise<PaymentRequest> {
  const memberId = await assertMemberAccount(input.user);
  assertReceipt(input.receipt);
  // بدون عکس رسید، حداقل یک توضیح متنی الزامی است تا مدیر بتواند درخواست را بررسی کند.
  if (!input.receipt && !(input.note ?? "").trim()) {
    throw new Error("اگر عکس رسید ندارید، نوشتن توضیح پرداخت در یادداشت الزامی است.");
  }
  if (!(Number(input.amount) > 0)) {
    throw new Error("مبلغ پرداخت باید عددی بزرگ‌تر از صفر باشد.");
  }
  const db = await readDb();
  if (input.kind === "installment") {
    const loan = input.loanId ? db.bank.loans.find((l) => l.id === input.loanId) : undefined;
    if (!loan || loan.memberId !== memberId) {
      throw new Error("وام مورد نظر پیدا نشد.");
    }
    // برای هر قسط فقط یک درخواست معلق؛ جلوگیری از تأیید دوبارهٔ همان قسط
    const dupPending = db.paymentRequests.some(
      (r) =>
        r.kind === "installment" &&
        r.status === "pending" &&
        r.loanId === input.loanId &&
        r.installmentNumber === input.installmentNumber,
    );
    if (dupPending) {
      throw new Error("برای این قسط یک درخواست پرداخت در انتظار تأیید وجود دارد.");
    }
  }
  const request: PaymentRequest = {
    id: bankUid(),
    kind: input.kind,
    memberId,
    userId: input.user.id,
    username: input.user.username,
    amount: input.amount,
    receipt: input.receipt,
    note: input.note?.trim() ?? "",
    status: "pending",
    loanId: input.loanId,
    installmentNumber: input.installmentNumber,
    createdAt: new Date().toISOString(),
  };
  db.paymentRequests.unshift(request);
  await writeDb(db);
  return request;
}

export async function createLoanRequest(input: {
  user: User;
  amount: number;
  months: number;
  reason: string;
}): Promise<LoanRequest> {
  const memberId = await assertMemberAccount(input.user);
  if (!(Number(input.amount) > 0)) {
    throw new Error("مبلغ درخواستی باید عددی بزرگ‌تر از صفر باشد.");
  }
  const months = Math.floor(Number(input.months));
  if (!Number.isFinite(months) || months < 1 || months > 60) {
    throw new Error("مدت بازپرداخت باید بین ۱ تا ۶۰ ماه باشد.");
  }
  const db = await readDb();
  const request: LoanRequest = {
    id: bankUid(),
    memberId,
    userId: input.user.id,
    username: input.user.username,
    amount: input.amount,
    months,
    reason: input.reason.trim(),
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  db.loanRequests.unshift(request);
  await writeDb(db);
  return request;
}

export async function listUserRequests(userId: string): Promise<{
  paymentRequests: PaymentRequest[];
  loanRequests: LoanRequest[];
}> {
  const db = await readDb();
  return {
    paymentRequests: db.paymentRequests.filter((r) => r.userId === userId),
    loanRequests: db.loanRequests.filter((r) => r.userId === userId),
  };
}

export async function listAllRequests(): Promise<{
  paymentRequests: PaymentRequest[];
  loanRequests: LoanRequest[];
}> {
  const db = await readDb();
  return { paymentRequests: db.paymentRequests, loanRequests: db.loanRequests };
}

// ---------- درخواست‌های خوانده‌نشده (اعلان ادمین) ----------
//
// «خوانده‌نشده» بدون تغییر schema دیتابیس پیاده‌سازی شده است: یک ردیف نشانگر
// (cursor) با id ثابت در bank_audit نگه داشته می‌شود که تاریخ آخرین بازدید
// ادمین از صفحه درخواست‌ها را دارد. هر درخواست pending که createdAt جدیدتری
// از آن نشانگر داشته باشد «خوانده‌نشده» است. این روش هم با fallback فایل و
// هم با Supabase (بدون مایگریشن) کار می‌کند. تنها نقطه ضعف: اگر بین دو بازدید
// ادمین بیش از سقف ۱۰۰۰ رکورد audit جدید ثبت شود، نشانگر پاک می‌شود و همه
// درخواست‌های pending یک‌بار «خوانده‌نشده» دیده می‌شوند (بی‌ضرر برای داده).

/** id ثابت ردیف نشانگر آخرین بازدید ادمین از درخواست‌ها */
export const REQUESTS_READ_CURSOR_ID = "admin-requests-read-cursor";

const REQUESTS_READ_DETAIL = "مشاهده درخواست‌های اعضا توسط مدیر";

function readCursorAt(bank: BankDatabase): string {
  return bank.auditLog.find((a) => a.id === REQUESTS_READ_CURSOR_ID)?.at ?? "";
}

/** آخرین زمانی که ادمین صفحه درخواست‌ها را دیده است ("" یعنی هرگز) */
export async function getRequestsReadCursor(): Promise<string> {
  const db = await readDb();
  return readCursorAt(db.bank);
}

/**
 * ثبت بازدید ادمین از صفحه درخواست‌ها — همه درخواست‌های pending تا همین لحظه
 * «خوانده‌شده» می‌شوند (نشانگر به زمان حال جلو می‌رود) و زمان جدید برمی‌گردد.
 */
export async function markRequestsRead(): Promise<string> {
  const db = await readDb();
  const at = new Date().toISOString();
  const existing = db.bank.auditLog.find((a) => a.id === REQUESTS_READ_CURSOR_ID);
  if (existing) {
    existing.at = at;
    existing.detail = REQUESTS_READ_DETAIL;
  } else {
    db.bank.auditLog.unshift({
      id: REQUESTS_READ_CURSOR_ID,
      at,
      action: "read",
      kind: "درخواست‌ها",
      recordId: "all",
      detail: REQUESTS_READ_DETAIL,
    });
  }
  await writeDb(db);
  return at;
}

export type UnreadPayout = {
  requestId: string;
  username: string;
  /** مبلغ تسهیلاتِ درخواست مربوطه */
  amount: number;
  holder: string;
  sheba: string;
  cardNumber: string;
  submittedAt: string;
};

export type UnreadRequests = {
  count: number;
  paymentCount: number;
  loanCount: number;
  /** حساب‌های واریز تسهیلات (شبا/کارت) که بعد از آخرین بازدید ادمین ارسال شده‌اند (جلسه ۳۷) */
  payoutCount: number;
  payouts: UnreadPayout[];
  lastReadAt: string;
  paymentRequests: PaymentRequest[];
  loanRequests: LoanRequest[];
};

/** درخواست‌های خوانده‌نشده = pending با createdAt جدیدتر از آخرین بازدید ادمین؛
 *  جلسه ۳۷: حساب‌های شبا/کارت ارسال‌شدهٔ اعضا هم شمرده می‌شوند تا زنگوله ادمین
 *  ارسال شبا را نشان دهد (submittedAt جدیدتر از نشانگر = خوانده‌نشده). */
export async function getUnreadRequests(): Promise<UnreadRequests> {
  const db = await readDb();
  const lastReadAt = readCursorAt(db.bank);
  const isNew = (r: { status: RequestStatus; createdAt: string }) =>
    r.status === "pending" && (!lastReadAt || r.createdAt > lastReadAt);
  const paymentRequests = db.paymentRequests.filter(isNew);
  const loanRequests = db.loanRequests.filter(isNew);
  const payouts: UnreadPayout[] = [];
  for (const [requestId, payout] of Object.entries(db.bank.settings.loanPayoutAccounts ?? {})) {
    if (!payout.submittedAt || (lastReadAt && payout.submittedAt <= lastReadAt)) continue;
    const request = db.loanRequests.find((r) => r.id === requestId);
    if (!request) continue;
    payouts.push({
      requestId,
      username: request.username,
      amount: request.amount,
      holder: payout.holder,
      sheba: payout.sheba,
      cardNumber: payout.cardNumber,
      submittedAt: payout.submittedAt,
    });
  }
  payouts.sort((a, b) => (a.submittedAt < b.submittedAt ? 1 : -1));
  return {
    count: paymentRequests.length + loanRequests.length + payouts.length,
    paymentCount: paymentRequests.length,
    loanCount: loanRequests.length,
    payoutCount: payouts.length,
    payouts,
    lastReadAt,
    paymentRequests,
    loanRequests,
  };
}

// ---------- زنگوله اعلان‌های عضو (جلسه سی‌وهفتم) ----------
//
// پیام‌های مدیر به عضو: نتیجهٔ بررسی درخواست‌ها (تأیید/رد) + یادداشت مدیر
// (reviewNote). «خوانده‌نشده» با نشانگر زمانی per-user در همان ستون jsonb
// bank_settings (نشانهٔ __member_notif_v1) نگه داشته می‌شود — بدون مایگریشن،
// هم روی فایل و هم روی Supabase کار می‌کند. هر بررسی جدید (reviewedAt
// جدیدتر از نشانگر) یک اعلان خوانده‌نشده است.

export type MemberNotification = {
  id: string;
  kind: "loan" | "share" | "installment";
  status: Exclude<RequestStatus, "pending">;
  amount: number;
  /** فقط برای درخواست تسهیلات: مدت بازپرداخت به ماه */
  months?: number;
  /** فقط برای پرداخت قسط: شماره قسط */
  installmentNumber?: number;
  reviewedAt: string;
  /** یادداشت/پیام مدیر هنگام بررسی */
  reviewNote: string;
};

/**
 * اعلان‌های خوانده‌نشدهٔ یک عضو — نتیجهٔ بررسی درخواست‌هایش بعد از آخرین بازدید زنگوله.
 * جلسهٔ ۱۱۲ — اعلان‌های رویدادی (ثبت مستقیم وام/پرداخت سهام از پنل مدیر) هم با
 * همان نشانگر زمانی شمرده می‌شوند و در فیلد جداگانهٔ events برمی‌گردند تا پنل
 * زنگوله و اعلان سیستم اندروید از هر دو منبع استفاده کنند.
 */
export async function getMemberNotifications(
  user: Pick<User, "id">,
): Promise<{
  count: number;
  lastSeenAt: string;
  items: MemberNotification[];
  events: BankMemberEvent[];
}> {
  const db = await readDb();
  const lastSeenAt = db.bank.settings.memberNotifCursors?.[user.id] ?? "";
  const isFresh = (r: {
    userId: string;
    status: RequestStatus;
    reviewedAt?: string;
  }) => !!r.reviewedAt && r.status !== "pending" && (!lastSeenAt || r.reviewedAt > lastSeenAt);
  const items: MemberNotification[] = [];
  for (const r of db.loanRequests) {
    if (r.userId !== user.id || !isFresh(r)) continue;
    items.push({
      id: r.id,
      kind: "loan",
      status: r.status === "approved" ? "approved" : "rejected",
      amount: r.amount,
      months: r.months,
      reviewedAt: r.reviewedAt!,
      reviewNote: r.reviewNote ?? "",
    });
  }
  for (const r of db.paymentRequests) {
    if (r.userId !== user.id || !isFresh(r)) continue;
    items.push({
      id: r.id,
      kind: r.kind,
      status: r.status === "approved" ? "approved" : "rejected",
      amount: r.amount,
      installmentNumber: r.installmentNumber,
      reviewedAt: r.reviewedAt!,
      reviewNote: r.reviewNote ?? "",
    });
  }
  items.sort((a, b) => (a.reviewedAt < b.reviewedAt ? 1 : -1));
  // جلسهٔ ۱۱۲ — اعلان‌های رویدادی بعد از همان نشانگر خوانده‌شده‌اند تا با باز کردن
  // زنگوله (POST) خودبه‌خود پاک شوند و نشان قرمز هر سه منبع را یک‌جا نشان دهد
  const events = ensureMemberEvents(db)
    .filter((e) => e.userId === user.id && (!lastSeenAt || e.at > lastSeenAt))
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 20);
  return { count: items.length + events.length, lastSeenAt, items, events };
}

/** ثبت بازدید عضو از زنگوله — همه اعلان‌هایش تا همین لحظه خوانده‌شده می‌شوند */
export async function markMemberNotificationsSeen(user: Pick<User, "id">): Promise<string> {
  const db = await readDb();
  const at = new Date().toISOString();
  db.bank.settings.memberNotifCursors = {
    ...(db.bank.settings.memberNotifCursors ?? {}),
    [user.id]: at,
  };
  await writeDb(db);
  return at;
}

// ---------- پیام‌رسان دوطرفهٔ مدیر ↔ اعضا (جلسه ۴۹) ----------
//
// به درخواست کاربر: «امکان انتخاب اطلاعات برای مدیر و ارسال به اعضا وجود داشته
// باشد؛ برای یوزرها نیز چنین امکانی وجود داشته باشد». مدیر متن (یا اطلاعات
// آماده مثل حساب واریز) را انتخاب می‌کند و به «همه اعضا» یا اعضای منتخب
// می‌فرستد؛ عضو هم می‌تواند پیام به مدیر بفرستد. ذخیره‌سازی در همان ستون
// jsonb bank_settings با نشانهٔ __messages_v1 — بدون مایگریشن، هم روی فایل
// و هم روی Supabase کار می‌کند.

/** سقف طول پیام */
const MESSAGE_MAX_LEN = 2000;

/** اطمینان از شکل درست messages در تنظیمات — پشتیبان‌های قدیمی این فیلد را ندارند */
function ensureMessages(db: Database): BankMessages {
  if (
    !db.bank.settings.messages ||
    typeof db.bank.settings.messages !== "object" ||
    Array.isArray(db.bank.settings.messages)
  ) {
    db.bank.settings.messages = { fromAdmin: [], fromMembers: [] };
  }
  return db.bank.settings.messages;
}

export type AdminMessagesOverview = {
  /** پیام‌های ارسال‌شدهٔ مدیر (جدیدترین اول) */
  sent: AdminMessage[];
  /** پیام‌های رسیده از اعضا (جدیدترین اول) */
  inbox: MemberMessage[];
  /** تعداد پیام خوانده‌نشده از اعضا */
  unreadInbox: number;
};

/** نمای کلی پیام‌رسان برای مدیر */
export async function getAdminMessagesOverview(): Promise<AdminMessagesOverview> {
  const db = await readDb();
  const messages = ensureMessages(db);
  const sent = [...messages.fromAdmin].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const inbox = [...messages.fromMembers].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  return {
    sent,
    inbox,
    unreadInbox: messages.fromMembers.filter((m) => !m.read).length,
  };
}

/** ارسال پیام مدیر به اعضا — recipients «all» یا فهرست شناسهٔ کاربرهای گیرنده */
export async function sendAdminMessage(input: {
  text: string;
  recipients: "all" | string[];
}): Promise<AdminMessage> {
  const text = input.text.trim();
  if (!text) throw new Error("متن پیام خالی است.");
  if (text.length > MESSAGE_MAX_LEN) throw new Error("متن پیام بیش از حد مجاز است.");
  let recipients: "all" | string[];
  if (input.recipients === "all") {
    recipients = "all";
  } else {
    const db = await readDb();
    const validIds = new Set(
      db.users.filter((u) => u.role === "member").map((u) => u.id),
    );
    const ids = Array.isArray(input.recipients)
      ? Array.from(new Set(input.recipients.filter((id) => typeof id === "string" && validIds.has(id))))
      : [];
    if (ids.length === 0) throw new Error("حداقل یک گیرنده انتخاب کنید.");
    recipients = ids;
  }
  const db = await readDb();
  const messages = ensureMessages(db);
  const message: AdminMessage = {
    id: bankUid(),
    text,
    createdAt: new Date().toISOString(),
    recipients,
    readBy: {},
  };
  messages.fromAdmin.unshift(message);
  await writeDb(db);
  return message;
}

/** خواندن پیام‌های اعضا توسط مدیر — همه به‌عنوان خوانده‌شده ثبت می‌شوند */
export async function markMemberInboxRead(): Promise<number> {
  const db = await readDb();
  const messages = ensureMessages(db);
  let count = 0;
  for (const m of messages.fromMembers) {
    if (!m.read) {
      m.read = true;
      count++;
    }
  }
  if (count > 0) await writeDb(db);
  return count;
}

export type MemberMessagesView = {
  /** پیام‌های مدیر خطاب به این عضو (جدیدترین اول) */
  fromAdmin: AdminMessage[];
  /** پیام‌های خود عضو به مدیر (جدیدترین اول) */
  mySent: MemberMessage[];
  /** تعداد پیام خوانده‌نشده از مدیر */
  unreadCount: number;
};

/** پیام‌های یک عضو — فقط پیام‌های خطاب به خودش (همهٔ اعضا یا شناسهٔ او) */
export async function getMemberMessages(
  user: Pick<User, "id">,
): Promise<MemberMessagesView> {
  const db = await readDb();
  const messages = ensureMessages(db);
  const addressed = messages.fromAdmin.filter(
    (m) => m.recipients === "all" || (Array.isArray(m.recipients) && m.recipients.includes(user.id)),
  );
  const fromAdmin = [...addressed].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const mySent = [...messages.fromMembers]
    .filter((m) => m.userId === user.id)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const unreadCount = fromAdmin.filter((m) => !m.readBy[user.id]).length;
  return { fromAdmin, mySent, unreadCount };
}

/** ثبت بازدید عضو از پیام‌های مدیر — همهٔ پیام‌های خطاب به او خوانده‌شده می‌شوند */
export async function markMemberMessagesSeen(user: Pick<User, "id">): Promise<number> {
  const db = await readDb();
  const messages = ensureMessages(db);
  const at = new Date().toISOString();
  let count = 0;
  for (const m of messages.fromAdmin) {
    const mine =
      m.recipients === "all" || (Array.isArray(m.recipients) && m.recipients.includes(user.id));
    if (mine && !m.readBy[user.id]) {
      m.readBy[user.id] = at;
      count++;
    }
  }
  if (count > 0) await writeDb(db);
  return count;
}

/** ارسال پیام عضو به مدیر */
export async function sendMemberMessage(
  user: Pick<User, "id" | "username" | "fullName">,
  text: string,
): Promise<MemberMessage> {
  const trimmed = text.trim();
  if (!trimmed) throw new Error("متن پیام خالی است.");
  if (trimmed.length > MESSAGE_MAX_LEN) throw new Error("متن پیام بیش از حد مجاز است.");
  const db = await readDb();
  const messages = ensureMessages(db);
  const message: MemberMessage = {
    id: bankUid(),
    userId: user.id,
    username: user.username,
    fullName: user.fullName,
    text: trimmed,
    createdAt: new Date().toISOString(),
    read: false,
  };
  messages.fromMembers.unshift(message);
  await writeDb(db);
  return message;
}

/** بررسی درخواست پرداخت توسط ادمین؛ تأیید = ثبت رکورد واقعی در بانک (یک write) */
export async function reviewPaymentRequest(
  id: string,
  action: "approve" | "reject",
  reviewNote?: string,
): Promise<PaymentRequest> {
  const db = await readDb();
  const request = db.paymentRequests.find((r) => r.id === id);
  if (!request) {
    throw new Error("درخواست پیدا نشد.");
  }
  if (request.status !== "pending") {
    throw new Error("این درخواست قبلاً بررسی شده است.");
  }
  const now = new Date().toISOString();
  if (action === "approve") {
    if (request.kind === "share") {
      const member = db.bank.members.find((m) => m.id === request.memberId);
      const deposit: BankDeposit = {
        id: bankUid(),
        memberId: member ? member.id : null,
        memberName: member ? member.name : "واریزی متفرقه",
        type: "share",
        title: defaultDepositTitle(db.bank, "share"),
        amount: request.amount,
        periodKey: parseSharePeriod("", new Date()),
        createdAt: now,
      };
      db.bank.deposits.unshift(deposit);
      recalcMemberTotals(db.bank);
      addAudit(
        db.bank,
        "ثبت",
        "واریزی",
        deposit.id,
        `واریزی سهام ${faAmount(request.amount)} تومانی از پرداخت تأییدشده کاربر «${request.username}» ثبت شد.`,
      );
    } else {
      const loan = request.loanId ? db.bank.loans.find((l) => l.id === request.loanId) : undefined;
      if (!loan) {
        throw new Error("وام مربوط به این قسط پیدا نشد.");
      }
      const payment: BankLoanPayment = {
        id: bankUid(),
        amount: request.amount,
        paidAt: now,
        note: `پرداخت قسط ${request.installmentNumber ?? ""} توسط کاربر «${request.username}»`.trim(),
        // جلسه ۷۹ — رسید درخواست تأییدشده به خودِ پرداخت منتقل می‌شود تا در فهرست
        // پرداخت‌های وام (پنل مدیر) هم قابل دیدن باشد
        ...(request.receipt ? { receipt: request.receipt } : {}),
      };
      loan.payments.push(payment);
      const remaining = loanRemaining(loan);
      if (remaining === 0 && loan.status === "active") {
        loan.status = "paid";
      }
      addAudit(
        db.bank,
        "ثبت",
        "پرداخت",
        payment.id,
        `پرداخت قسط ${faAmount(request.amount)} تومانی وام عضو «${loan.memberName}» از پرداخت تأییدشده کاربر ثبت شد (مانده ${faAmount(remaining)} تومان).`,
      );
    }
  }
  request.status = action === "approve" ? "approved" : "rejected";
  request.reviewedAt = now;
  request.reviewNote = reviewNote?.trim() ?? "";
  await writeDb(db);
  return request;
}

/** تاریخ شمسی حدود یک ماه بعد از امروز (روز بیشتر از ۲۹/۳۰/۳۱ هر ماه شمسی بسته می‌شود) */
function nextMonthJalaliDay(now: Date = new Date()): string {
  const p = jalaliParts(now);
  let year = p.year;
  let month = p.month + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  const maxDay = month <= 6 ? 31 : month <= 11 ? 30 : 29;
  const day = Math.min(p.day, maxDay);
  return `${year}/${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

/**
 * ثبت شماره حساب/شبای عضو برای دریافت مبلغ تسهیلات — فقط بعد از تأیید درخواست
 * توسط خودِ عضوِ همان درخواست (جلسه سی‌وششم). حساب در همون ستون jsonb
 * bank_settings پک می‌شود و مدیر آن را در صفحه درخواست‌ها می‌بیند.
 */
export async function submitLoanPayoutAccount(input: {
  userId: string;
  requestId: string;
  holder?: string;
  cardNumber?: string;
  sheba?: string;
  note?: string;
}): Promise<LoanPayoutAccount> {
  const db = await readDb();
  const request = db.loanRequests.find((r) => r.id === input.requestId);
  if (!request) {
    throw new Error("درخواست تسهیلات پیدا نشد.");
  }
  if (request.userId !== input.userId) {
    throw new Error("این درخواست متعلق به حساب شما نیست.");
  }
  if (request.status !== "approved") {
    throw new Error("ارسال شماره حساب فقط بعد از تأیید تسهیلات امکان‌پذیر است.");
  }
  const digits = (v: string) => normalizeDigits(String(v ?? "")).replace(/[\s-]/g, "");
  const card = digits(input.cardNumber ?? "");
  if (card && !/^\d{16}$/.test(card)) {
    throw new Error("شماره کارت باید ۱۶ رقم باشد.");
  }
  const sheba = digits(input.sheba ?? "").toUpperCase();
  if (sheba && !/^IR\d{24}$/.test(sheba)) {
    throw new Error("شماره شبا باید IR و ۲۴ رقم باشد.");
  }
  if (!card && !sheba) {
    throw new Error("شماره کارت یا شماره شبا را وارد کنید.");
  }
  const payout: LoanPayoutAccount = {
    holder: String(input.holder ?? "").trim().slice(0, 60),
    cardNumber: card,
    sheba,
    note: String(input.note ?? "").trim().slice(0, 300),
    submittedAt: new Date().toISOString(),
  };
  db.bank.settings.loanPayoutAccounts = {
    ...(db.bank.settings.loanPayoutAccounts ?? {}),
    [request.id]: payout,
  };
  addAudit(
    db.bank,
    "ارسال",
    "حساب تسهیلات",
    request.id,
    `عضو «${request.username}» برای واریز تسهیلات ${faAmount(request.amount)} تومانی شماره حساب ارسال کرد${
      payout.sheba ? ` — شبا ${payout.sheba}` : ""
    }${payout.cardNumber ? ` — کارت ${payout.cardNumber}` : ""}`,
  );
  await writeDb(db);
  return payout;
}

/** ویرایش درخواست تسهیلات معلق توسط ادمین (مبلغ / مدت / دلیل) */
export async function updateLoanRequest(
  id: string,
  patch: { amount?: number; months?: number; reason?: string },
): Promise<LoanRequest> {
  const db = await readDb();
  const request = db.loanRequests.find((r) => r.id === id);
  if (!request) {
    throw new Error("درخواست پیدا نشد.");
  }
  if (request.status !== "pending") {
    throw new Error("فقط درخواست‌های در انتظار تأیید قابل ویرایش هستند.");
  }
  if (patch.amount !== undefined) {
    const amount = Number(patch.amount);
    if (!(amount > 0)) {
      throw new Error("مبلغ درخواستی باید عددی بزرگ‌تر از صفر باشد.");
    }
    request.amount = amount;
  }
  if (patch.months !== undefined) {
    const months = Math.floor(Number(patch.months));
    if (!Number.isFinite(months) || months < 1 || months > 60) {
      throw new Error("مدت بازپرداخت باید بین ۱ تا ۶۰ ماه باشد.");
    }
    request.months = months;
  }
  if (patch.reason !== undefined) {
    request.reason = patch.reason.trim().slice(0, 1000);
  }
  await writeDb(db);
  return request;
}

/**
 * بررسی درخواست تسهیلات توسط ادمین؛ تأیید نهایی = ثبت خودکار وام واقعی در بانک
 * (یک write) تا وام بلافاصله در پنل ادمین (تب وام‌ها) و پنل عضو دیده شود.
 * سود (تومان)، حالت سود (اضافه به انتها / کسر از ابتدا) و تاریخ شمسی اولین قسط
 * در گزینه‌های تأیید قابل تنظیم است؛ اگر داده نشود سود صفر با حالت «اضافه به
 * انتها» و اولین قسط حدود یک ماه بعد ثبت می‌شود. جدول اقساط خودکار است و ادمین
 * می‌تواند بعداً از تب وام‌ها ویرایشش کند.
 */
export type LoanApproveOptions = {
  interestAmount?: number;
  interestMode?: BankLoan["interestMode"];
  firstDue?: string;
};

export async function reviewLoanRequest(
  id: string,
  action: "approve" | "reject",
  reviewNote?: string,
  options?: LoanApproveOptions,
): Promise<LoanRequest> {
  const db = await readDb();
  const request = db.loanRequests.find((r) => r.id === id);
  if (!request) {
    throw new Error("درخواست پیدا نشد.");
  }
  if (request.status !== "pending") {
    throw new Error("این درخواست قبلاً بررسی شده است.");
  }
  const now = new Date().toISOString();
  if (action === "approve") {
    const member = db.bank.members.find((m) => m.id === request.memberId);
    if (!member) {
      throw new Error(
        "عضو این درخواست در بانک پیدا نشد؛ ابتدا عضو را بازسازی کنید یا درخواست را رد کنید.",
      );
    }
    let interestAmount = 0;
    if (options?.interestAmount !== undefined && options.interestAmount !== null) {
      interestAmount = Math.floor(Number(options.interestAmount));
      if (!Number.isFinite(interestAmount) || interestAmount < 0) {
        throw new Error("سود باید عددی بزرگ‌تر یا مساوی صفر باشد.");
      }
    }
    let interestMode: BankLoan["interestMode"] = "end";
    if (options?.interestMode !== undefined && options.interestMode !== null) {
      if (options.interestMode !== "beginning" && options.interestMode !== "end") {
        throw new Error("حالت سود باید «کسر از ابتدا» یا «اضافه به انتها» باشد.");
      }
      interestMode = options.interestMode;
    }
    const firstDueRaw = typeof options?.firstDue === "string" ? options.firstDue.trim() : "";
    let firstDue = nextMonthJalaliDay();
    if (firstDueRaw) {
      const parsed = jalaliToDate(firstDueRaw);
      if (!parsed) {
        throw new Error("تاریخ اولین قسط را شمسی و به شکل ۱۴۰۵/۰۸/۲۷ وارد کنید.");
      }
      const p = jalaliParts(parsed);
      firstDue = `${p.year}/${String(p.month).padStart(2, "0")}/${String(p.day).padStart(2, "0")}`;
    }
    const principal = request.amount;
    const installmentCount = request.months;
    const { totalAmount, disbursedAmount } = loanTotals(principal, interestAmount, interestMode);
    const schedule = makeSchedule({
      total: totalAmount,
      months: installmentCount,
      firstDue,
      mode: "auto",
    });
    const interestLabel =
      interestAmount > 0
        ? ` با سود ${faAmount(interestAmount)} تومان${interestMode === "beginning" ? " (کسر از ابتدا)" : ""}`
        : "";
    const loan: BankLoan = {
      id: bankUid(),
      memberId: member.id,
      memberName: member.name,
      principal,
      interestMode,
      interestAmount,
      totalAmount,
      disbursedAmount,
      installmentCount,
      schedule,
      payments: [],
      status: "active",
      note: `ثبت خودکار از تأیید نهایی درخواست تسهیلات کاربر «${request.username}»${interestLabel}${
        reviewNote?.trim() ? ` — ${reviewNote.trim()}` : ""
      }`,
      createdAt: now,
    };
    db.bank.loans.unshift(loan);
    addAudit(
      db.bank,
      "ثبت",
      "وام",
      loan.id,
      `وام ${faAmount(principal)} تومانی برای عضو «${member.name}» با ${installmentCount.toLocaleString("fa-IR")} قسط${
        interestAmount > 0
          ? ` و سود ${faAmount(interestAmount)} تومان${interestMode === "beginning" ? " (کسر از ابتدا)" : ""}`
          : ""
      } و کل بازپرداخت ${faAmount(totalAmount)} تومان، از تأیید نهایی درخواست تسهیلات به‌صورت خودکار ثبت شد.`,
    );
    addAudit(
      db.bank,
      "تأیید",
      "درخواست",
      request.id,
      `درخواست تسهیلات کاربر «${request.username}» تأیید نهایی شد و وام آن در بانک ثبت گردید.`,
    );
  }
  request.status = action === "approve" ? "approved" : "rejected";
  request.reviewedAt = now;
  request.reviewNote = reviewNote?.trim() ?? "";
  await writeDb(db);
  return request;
}

/** تغییر رمز توسط خود کاربر (بعد از تأیید رمز فعلی در route) */
export async function updateUserPassword(id: string, newPassword: string): Promise<User | null> {
  const db = await readDb();
  const user = db.users.find((u) => u.id === id);
  if (!user) return null;
  const { hash, salt } = hashPassword(newPassword);
  user.passwordHash = hash;
  user.salt = salt;
  await writeDb(db);
  return user;
}
