"use client";

import { useEffect, useMemo, useState } from "react";
import {
  jalaliParts,
  jalaliToDate,
  memberDebt,
  memberNet,
  memberShareDue,
  monthKey,
  normalizeDigits,
  normalizeSearchText,
} from "@/lib/bank";
import type {
  BankDeposit,
  BankLoan,
  BankMember,
  BankMemberHistoryEntry,
  PublicUser,
} from "@/lib/db";
import MemberDetail from "./MemberDetail";
import JalaliCalendar from "./JalaliCalendar";
import { useHydrated } from "./useHydrated";
import { downloadCsv } from "./csv";

type MembersTabProps = {
  members: BankMember[];
  deposits: BankDeposit[];
  loans: BankLoan[];
  amountPerShare: number;
  /** سوابق دستی همهٔ اعضا — کلید = شناسه عضو (جلسه ۷۹) */
  memberHistory: Record<string, BankMemberHistoryEntry[]>;
  onRefresh: () => void;
};

type MemberFormState = {
  name: string;
  shares: string;
  phone: string;
  gender: "male" | "female";
  note: string;
  /** جلسهٔ ۹۹ — تاریخ عضویت شمسی برای ورودی متنی «۱۴۰۵/۰۹/۰۵» */
  createdAtText: string;
  /** جلسهٔ ۹۹ — همان تاریخ به‌صورت ISO برای مقدار تقویم شمسی (رشتهٔ خالی = نامشخص/امروز) */
  createdAtIso: string;
  /**
   * جلسهٔ ۱۰۰ — معاف از قاعدهٔ «مبلغ ثابت ماهانهٔ سهام»؛ برای اعضایی که واریزی
   * منظم ندارند و نباید در وضعیت عقب‌افتاده حساب شوند (مثل خاطره)
   */
  shareDueExempt: boolean;
};

const EMPTY_FORM: MemberFormState = {
  name: "",
  shares: "1",
  phone: "",
  gender: "male",
  note: "",
  createdAtText: "",
  createdAtIso: "",
  shareDueExempt: false,
};

function faNum(value: number): string {
  return value.toLocaleString("fa-IR");
}

/** جلسهٔ ۹۹ — تبدیل ISO به رشته شمسی ۱۴۰۵/۰۹/۰۵ برای ورودی تاریخ عضویت */
function isoToJalaliText(iso: string): string {
  const parts = jalaliParts(new Date(iso));
  if (!parts.year) return "";
  return `${parts.year}/${String(parts.month).padStart(2, "0")}/${String(
    parts.day,
  ).padStart(2, "0")}`;
}

function toMoney(value: number): string {
  return `${faNum(Math.round(value))} تومان`;
}

const jalaliDateFmt = new Intl.DateTimeFormat("fa-IR-u-ca-persian", {
  dateStyle: "medium",
});

function faDate(iso: string): string {
  const date = iso ? new Date(iso) : null;
  if (!date || Number.isNaN(date.getTime())) return "—";
  return jalaliDateFmt.format(date);
}

type MemberRow = {
  member: BankMember;
  /** محاسبات تعهد — فقط پس از hydration پر می‌شود */
  due: ReturnType<typeof memberShareDue> | null;
  debt: number | null;
  /** جلسهٔ ۱۱۴ — تعداد وام‌های جاری و تسویه‌شدهٔ عضو (لغوشده‌ها شمرده نمی‌شوند) */
  loanCounts: { active: number; paid: number };
};

export default function MembersTab({
  members,
  deposits,
  loans,
  amountPerShare,
  memberHistory,
  onRefresh,
}: MembersTabProps) {
  const hydrated = useHydrated();
  const [query, setQuery] = useState("");
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<MemberFormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<BankMember | null>(null);
  const [quickPayId, setQuickPayId] = useState<string | null>(null);
  /** عضو انتخاب‌شده برای پرونده مالی (استپ ۱۲) */
  const [detailId, setDetailId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  /** فهرست کاربران برای نشان دادن وضعیت حساب ورود هر عضو (فقط ادمین) */
  const [users, setUsers] = useState<PublicUser[]>([]);
  /** عضوی که پنل حساب ورود او باز است */
  const [accountFor, setAccountFor] = useState<BankMember | null>(null);
  const [accountForm, setAccountForm] = useState({ username: "", password: "" });
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountError, setAccountError] = useState("");
  /** پس از ساخت حساب: نام کاربری/رمز برای ارسال به عضو (فقط همین یک‌بار نمایش) */
  const [accountDone, setAccountDone] = useState<{
    username: string;
    password: string;
  } | null>(null);

  useEffect(() => {
    fetch("/api/admin/users")
      .then((r) => (r.ok ? r.json() : { users: [] }))
      .then((d: { users?: PublicUser[] }) =>
        setUsers(Array.isArray(d.users) ? d.users : []),
      )
      .catch(() => undefined);
  }, []);

  const rows = useMemo(() => {
    if (!hydrated) return [];
    const now = new Date();
    return members.map((member) => ({
      member,
      due: memberShareDue(member, deposits, amountPerShare, now),
      debt: memberDebt(member, deposits, loans, amountPerShare, now),
      // جلسهٔ ۱۱۴ — «در صفحه اول اعضا تعداد وام هایی تسویه شده و جاری عضو مشخص باشد»
      loanCounts: {
        active: loans.filter((l) => l.memberId === member.id && l.status === "active").length,
        paid: loans.filter((l) => l.memberId === member.id && l.status === "paid").length,
      },
    }));
  }, [members, deposits, loans, amountPerShare, hydrated]);

  const filtered = useMemo(() => {
    const q = normalizeSearchText(query);
    if (!q) return rows;
    return rows.filter(({ member }) =>
      normalizeSearchText(`${member.name} ${member.phone}`).includes(q),
    );
  }, [rows, query]);

  /** memberId → حساب کاربری متصل؛ برای نشان دادن وضعیت حساب ورود عضو */
  const accountByMemberId = useMemo(() => {
    const map = new Map<string, PublicUser>();
    for (const u of users) {
      if (u.memberId) map.set(u.memberId, u);
    }
    return map;
  }, [users]);

  /**
   * جلسهٔ ۸۷ — جمع کل ستون‌های عددی جدول اعضا (ردیف tfoot پایین جدول)؛
   * فقط وقتی محاسبات hydration آماده‌اند نمایش داده می‌شود.
   */
  const totals = useMemo(() => {
    if (!hydrated) return null;
    let credit = 0;
    let left = 0;
    let debt = 0;
    let net = 0;
    let counted = 0;
    let activeLoans = 0;
    let settledLoans = 0;
    for (const row of filtered) {
      if (!row.due || row.debt == null) continue;
      // جلسهٔ ۱۰۷ — مانده خالص = جمع واریزی سهام − بدهی وام (بدون مانده تعهد)
      const netVal = row.member.settlementNet ?? memberNet(deposits, loans, row.member.id);
      credit += row.due.credit;
      left += row.due.left;
      debt += row.debt;
      net += netVal;
      activeLoans += row.loanCounts.active;
      settledLoans += row.loanCounts.paid;
      counted += 1;
    }
    if (counted === 0) return null;
    return { credit, left, debt, net, counted, activeLoans, settledLoans };
  }, [filtered, hydrated, deposits, loans]);

  const detailMember = detailId
    ? (members.find((m) => m.id === detailId) ?? null)
    : null;

  function openAdd() {
    setFormOpen(true);
    setEditingId(null);
    setForm(EMPTY_FORM);
    setError("");
  }

  function openEdit(member: BankMember) {
    setFormOpen(true);
    setEditingId(member.id);
    setForm({
      name: member.name,
      shares: String(member.shares),
      phone: member.phone,
      gender: member.gender,
      note: member.note,
      createdAtText: member.createdAt ? isoToJalaliText(member.createdAt) : "",
      createdAtIso: member.createdAt ?? "",
      shareDueExempt: member.shareDueExempt === true,
    });
    setError("");
  }

  /** جلسهٔ ۹۹ — تایپ دستی تاریخ: متن شمسی و ISO تقویم با هم هم‌گام می‌شوند */
  function editCreatedAtText(text: string) {
    const parsed = text.trim() ? jalaliToDate(text) : null;
    setForm((prev) => ({
      ...prev,
      createdAtText: text,
      createdAtIso: parsed ? parsed.toISOString() : "",
    }));
  }

  async function submitForm(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      // جلسهٔ ۹۹ — ویرایش دستی تاریخ عضویت: تبدیل شمسی به ISO؛ خالی یعنی بدون تغییر
      const patchExtras: { createdAt?: string } = {};
      if (editingId && form.createdAtText.trim()) {
        const createdAtDate = jalaliToDate(form.createdAtText);
        if (!createdAtDate) {
          setError("تاریخ عضویت شمسی معتبر نیست؛ مثل ۱۴۰۵/۰۹/۰۵ بنویسید.");
          return;
        }
        patchExtras.createdAt = createdAtDate.toISOString();
      }
      const response = await fetch(
        editingId ? `/api/bank/members/${editingId}` : "/api/bank/members",
        {
          method: editingId ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name.trim(),
            shares: Number(normalizeDigits(form.shares)),
            phone: form.phone.trim(),
            gender: form.gender,
            note: form.note.trim(),
            ...patchExtras,
            // جلسهٔ ۱۰۰ — فلگ معافیت فقط در ویرایش فرستاده می‌شود (در افزودن
            // خودکار false است و با ویرایش عضو بعداً قابل فعال‌کردن)
            ...(editingId ? { shareDueExempt: form.shareDueExempt } : {}),
          }),
        },
      );
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "ثبت عضو ناموفق بود.");
        return;
      }
      setEditingId(null);
      setForm(EMPTY_FORM);
      setFormOpen(false);
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/bank/members/${deleting.id}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = (await response.json()) as { error?: string };
        setError(data.error || "حذف عضو ناموفق بود.");
        return;
      }
      setDeleting(null);
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setBusy(false);
    }
  }

  /** پرداخت سریع سهم ماهانه: ثبت یک‌جای تعهد ماه جاری از کارت عضو */
  async function quickPayShare(member: BankMember, monthlyDue: number) {
    setQuickPayId(member.id);
    setError("");
    try {
      const response = await fetch("/api/bank/deposits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type: "share",
          memberId: member.id,
          memberName: member.name,
          title: "سهم ماهانه",
          amount: monthlyDue,
          periodKey: monthKey(new Date()),
        }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) {
        setError(data.error || "ثبت سهم ماهانه ناموفق بود.");
        return;
      }
      onRefresh();
    } catch {
      setError("ارتباط با سرور ناموفق بود.");
    } finally {
      setQuickPayId(null);
    }
  }

  function openAccountPanel(member: BankMember) {
    setAccountFor(member);
    setAccountForm({ username: "", password: "" });
    setAccountError("");
    setAccountDone(null);
  }

  /** ساخت حساب ورود برای عضو و اتصال آن به همان عضو (role=member) */
  async function submitAccount(event: React.FormEvent) {
    event.preventDefault();
    if (!accountFor) return;
    setAccountBusy(true);
    setAccountError("");
    try {
      const response = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: accountForm.username.trim(),
          password: accountForm.password,
          fullName: accountFor.name,
          phone: accountFor.phone,
          role: "member",
          memberId: accountFor.id,
        }),
      });
      const data = (await response.json()) as {
        user?: PublicUser;
        error?: string;
      };
      if (!response.ok) {
        setAccountError(data.error || "ساخت حساب ورود ناموفق بود.");
        return;
      }
      if (data.user) setUsers((prev) => [...prev, data.user as PublicUser]);
      setAccountDone({
        username: accountForm.username.trim(),
        password: accountForm.password,
      });
      setAccountForm({ username: "", password: "" });
    } catch {
      setAccountError("ارتباط با سرور ناموفق بود.");
    } finally {
      setAccountBusy(false);
    }
  }

  function nameTone(row: MemberRow): string {
    if (row.member.settled) {
      const net = row.member.settlementNet;
      if (net != null && net < 0) return "line-through text-amber-700 dark:text-amber-400";
      return "line-through text-emerald-700 dark:text-emerald-400";
    }
    return "";
  }

  const inputClass =
    "rounded-xl border border-zinc-200 bg-transparent px-3 py-2 text-sm dark:border-zinc-800";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="جست‌وجوی نام یا تلفن…"
          className={`${inputClass} min-w-48 flex-1`}
        />
        <button
          type="button"
          onClick={openAdd}
          className="rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-sm text-white dark:bg-primary-500 dark:text-white"
        >
          افزودن عضو
        </button>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
                "اعضا",
              [
                "نام",
                "تلفن",
                "جنسیت",
                "تعداد سهم",
                "تاریخ عضویت",
                "جمع واریزی سهام",
                "بدهی کل",
              ],
              filtered.map(({ member }) => {
                const now = new Date();
                const due = memberShareDue(member, deposits, amountPerShare, now);
                const debt = memberDebt(member, deposits, loans, amountPerShare, now);
                return [
                  member.name,
                  member.phone || "—",
                  member.gender === "female" ? "زن" : "مرد",
                  member.shares,
                  member.createdAt ? faDate(member.createdAt) : "—",
                  due.credit,
                  debt,
                ];
              }),
            )
          }
          className="rounded-xl border border-zinc-200 px-4 py-2 text-sm text-zinc-700 transition-colors hover:border-primary-400 dark:border-zinc-800 dark:text-zinc-300 dark:hover:border-zinc-600"
        >
          خروجی CSV
        </button>
      </div>

      {error && (
        <p className="text-sm text-red-600 dark:text-red-400">{error}</p>
      )}

      {detailMember ? (
        <MemberDetail
          member={detailMember}
          deposits={deposits}
          loans={loans}
          amountPerShare={amountPerShare}
          history={memberHistory[detailMember.id] ?? []}
          onBack={() => setDetailId(null)}
          onRefresh={onRefresh}
          /** جلسه ۸۵ — عملیات عضو از سر پروندهٔ مالی انجام می‌شود، نه فهرست */
          hasAccount={accountByMemberId.has(detailMember.id)}
          onEditMember={() => {
            setDetailId(null);
            openEdit(detailMember);
          }}
          onDeleteMember={() => {
            setDetailId(null);
            setDeleting(detailMember);
          }}
          onOpenAccount={() => {
            setDetailId(null);
            openAccountPanel(detailMember);
          }}
          onQuickPayShare={(monthlyDue) => quickPayShare(detailMember, monthlyDue)}
          quickPayBusy={quickPayId === detailMember.id}
        />
      ) : (
        <>
      {formOpen && (
        <form
          onSubmit={submitForm}
          className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-950"
        >
          <h3 className="text-sm font-medium">
            {editingId ? "ویرایش عضو" : "افزودن عضو"}
          </h3>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-zinc-500">
              نام *
              <input
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
                className={`${inputClass} w-full`}
              />
            </label>
            <label className="space-y-1 text-xs text-zinc-500">
              تعداد سهم *
              <input
                type="number"
                min={1}
                step={1}
                value={form.shares}
                onChange={(e) => setForm({ ...form, shares: e.target.value })}
                required
                className={`${inputClass} w-full`}
              />
            </label>
            <label className="space-y-1 text-xs text-zinc-500">
              تلفن
              <input
                dir="ltr"
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                className={`${inputClass} w-full`}
              />
            </label>
            <label className="space-y-1 text-xs text-zinc-500">
              جنسیت
              <select
                value={form.gender}
                onChange={(e) =>
                  setForm({ ...form, gender: e.target.value as "male" | "female" })
                }
                className={`${inputClass} w-full`}
              >
                <option value="male">مرد</option>
                <option value="female">زن</option>
              </select>
            </label>
            {/* جلسهٔ ۹۹ — ویرایش دستی تاریخ عضویت؛ فقط در حالت ویرایش (در افزودن خودکار امروز است) */}
            {editingId && (
              <label className="space-y-1 text-xs text-zinc-500">
                تاریخ عضویت شمسی
                <input
                  dir="ltr"
                  value={form.createdAtText}
                  onChange={(e) => editCreatedAtText(e.target.value)}
                  placeholder="۱۴۰۵/۰۹/۰۵"
                  className={`${inputClass} w-full text-left`}
                />
                <span className="block text-[11px] text-zinc-500">
                  با تقویم پایین هم می‌توانید انتخاب کنید؛ خالی یعنی بدون تغییر.
                </span>
              </label>
            )}
          </div>
          {editingId && (
            <div className="space-y-1">
              <span className="text-xs font-medium text-zinc-600 dark:text-zinc-300">
                تقویم شمسی — انتخاب تاریخ عضویت
              </span>
              <JalaliCalendar
                value={form.createdAtIso}
                onChange={(iso) =>
                  setForm((prev) => ({
                    ...prev,
                    createdAtText: isoToJalaliText(iso),
                    createdAtIso: iso,
                  }))
                }
              />
            </div>
          )}
          <label className="block space-y-1 text-xs text-zinc-500">
            یادداشت
            <textarea
              rows={2}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              className={`${inputClass} w-full`}
            />
          </label>
          {editingId && (
            <label className="flex items-start gap-2.5 rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-400">
              <input
                type="checkbox"
                checked={form.shareDueExempt}
                onChange={(e) =>
                  setForm({ ...form, shareDueExempt: e.target.checked })
                }
                className="mt-0.5 size-4 accent-primary-600"
              />
              <span>
                <span className="font-medium text-zinc-700 dark:text-zinc-300">
                  معاف از پرداخت ثابت ماهانهٔ سهام
                </span>
                — برای اعضایی که واریزی منظم ندارند (مثل خاطره). با فعال‌کردن،
                تعهد ماهانه و وضعیت «عقب‌افتاده» برای این عضو حساب نمی‌شود و فقط
                واریزی‌های واقعی او گزارش می‌شود.
              </span>
            </label>
          )}
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500 dark:text-white"
            >
              {editingId ? "ذخیره" : "ثبت عضو"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={openAdd}
                className="rounded-xl border border-zinc-200 px-4 py-2 text-sm text-zinc-700 dark:border-zinc-800 dark:text-zinc-300"
              >
                انصراف
              </button>
            )}
          </div>
        </form>
      )}

      {deleting && (
        <div className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm dark:border-red-900 dark:bg-red-950/40">
          <p>
            عضو «{deleting.name}» حذف شود؟ تراکنش‌ها و وام‌های ثبت‌شده او در
            فهرست‌ها با نام همان لحظه باقی می‌مانند.
          </p>
          <div className="mt-3 flex gap-2">
            <button
              type="button"
              onClick={confirmDelete}
              disabled={busy}
              className="rounded-xl bg-red-600 px-4 py-2 text-sm text-white disabled:opacity-50"
            >
              بله، حذف
            </button>
            <button
              type="button"
              onClick={() => setDeleting(null)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-sm dark:border-zinc-700"
            >
              انصراف
            </button>
          </div>
        </div>
      )}

      {accountFor && (
        <div className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4 text-sm shadow-sm dark:border-zinc-800 dark:bg-zinc-950">
          <h3 className="text-sm font-medium">
            حساب ورود برای عضو «{accountFor.name}»
          </h3>
          {accountByMemberId.get(accountFor.id) ? (
            <p className="leading-7">
              این عضو حساب ورود دارد: <span dir="ltr" className="font-medium">{accountByMemberId.get(accountFor.id)!.username}</span>
              {" — "}مدیریت و تغییر رمز از بخش «مدیریت کاربران» انجام می‌شود.
            </p>
          ) : (
            <p className="leading-7 text-zinc-500">
              عضو ثبت‌شده در فَم بانک خودش حساب ورود ندارد؛ با این فرم حساب بسازید و
              نام کاربری و رمز را برای عضو بفرستید. ورود از صفحه /login انجام می‌شود.
            </p>
          )}
          {accountDone && (
            <p className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 leading-7 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-300">
              حساب ساخته شد. نام کاربری: <span dir="ltr" className="font-medium">{accountDone.username}</span>
              {" — "}رمز: <span dir="ltr" className="font-medium">{accountDone.password}</span>
              {" ("}این پیام فقط همین یک‌بار نمایش داده می‌شود؛ برای عضو بفرستید.{")"}
            </p>
          )}
          {!accountByMemberId.get(accountFor.id) && !accountDone && (
            <form
              onSubmit={submitAccount}
              className="grid gap-3 sm:grid-cols-2"
            >
              <label className="space-y-1 text-xs text-zinc-500">
                نام کاربری (لاتین، حداقل ۳ نویسه)
                <input
                  dir="ltr"
                  required
                  minLength={3}
                  value={accountForm.username}
                  onChange={(e) =>
                    setAccountForm({ ...accountForm, username: e.target.value })
                  }
                  className={`${inputClass} w-full`}
                />
              </label>
              <label className="space-y-1 text-xs text-zinc-500">
                رمز عبور (حداقل ۶ نویسه)
                <input
                  dir="ltr"
                  type="text"
                  required
                  minLength={6}
                  value={accountForm.password}
                  onChange={(e) =>
                    setAccountForm({ ...accountForm, password: e.target.value })
                  }
                  className={`${inputClass} w-full`}
                />
              </label>
              {accountError && (
                <p className="text-sm text-red-600 dark:text-red-400 sm:col-span-2">
                  {accountError}
                </p>
              )}
              <div className="flex gap-2 sm:col-span-2">
                <button
                  type="submit"
                  disabled={accountBusy}
                  className="rounded-xl bg-primary-600 hover:bg-primary-700 px-4 py-2 text-sm text-white disabled:opacity-50 dark:bg-primary-500 dark:text-white"
                >
                  {accountBusy ? "در حال ساخت…" : "ساخت حساب"}
                </button>
              </div>
            </form>
          )}
          <div>
            <button
              type="button"
              onClick={() => setAccountFor(null)}
              className="rounded-xl border border-zinc-300 px-4 py-2 text-xs dark:border-zinc-700"
            >
              بستن
            </button>
          </div>
        </div>
      )}

      <p className="text-xs text-zinc-500">
        {faNum(filtered.length)} از {faNum(members.length)} عضو — با لمس هر ردیف،
        پروندهٔ مالی عضو باز می‌شود.
      </p>

      {filtered.length === 0 ? (
        <p className="text-sm text-zinc-500">
          {members.length === 0
            ? "هنوز عضوی ثبت نشده است؛ با «افزودن عضو» شروع کنید."
            : "عضویی مطابق جست‌وجو پیدا نشد."}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-zinc-200 shadow-sm dark:border-zinc-800">
          <table className="w-full min-w-[880px] text-right text-sm">
            <thead className="bg-zinc-100 text-xs text-zinc-500 dark:bg-zinc-900">
              <tr>
                <th className="px-4 py-3 font-medium">عضو</th>
                <th className="px-4 py-3 font-medium">جمع واریزی سهام</th>
                <th className="px-4 py-3 font-medium">مانده تعهد ماه</th>
                <th className="px-4 py-3 font-medium">بدهی کل</th>
                <th className="px-4 py-3 font-medium">مانده خالص</th>
                <th className="px-4 py-3 font-medium">وام‌ها</th>
                <th className="px-4 py-3 font-medium">وضعیت</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const { member, due, debt } = row;
                // جلسهٔ ۱۰۷ — مانده خالص = جمع واریزی سهام − بدهی وام (بدون مانده تعهد؛
                // مانده تعهد فقط ستون جداگانهٔ خودش و بدهی کل را تغذیه می‌کند)
                const net =
                  member.settlementNet ??
                  (due != null ? memberNet(deposits, loans, member.id) : null);
                return (
                  <tr
                    key={member.id}
                    onClick={() => setDetailId(member.id)}
                    className="cursor-pointer border-t border-zinc-200 transition-colors hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/60"
                  >
                    <td className="px-4 py-3">
                      <span className={`text-base font-bold ${nameTone(row)}`}>
                        {member.name}
                      </span>
                      {member.phone && (
                        <p className="mt-0.5 text-[11px] text-zinc-500" dir="ltr">
                          {member.phone}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {due ? toMoney(due.credit) : "…"}
                    </td>
                    <td
                      className={`px-4 py-3 text-xs ${
                        due && due.left > 0
                          ? "text-red-600 dark:text-red-400"
                          : "text-emerald-600 dark:text-emerald-400"
                      }`}
                    >
                      {due ? toMoney(due.left) : "…"}
                    </td>
                    <td className="px-4 py-3 text-xs">
                      {debt != null ? toMoney(debt) : "…"}
                    </td>
                    <td
                      className={`px-4 py-3 text-xs font-semibold ${
                        net != null && net < 0
                          ? "text-amber-700 dark:text-amber-400"
                          : "text-emerald-700 dark:text-emerald-400"
                      }`}
                    >
                      {net != null ? toMoney(net) : "…"}
                    </td>
                    {/* جلسهٔ ۱۱۴ — تعداد وام‌های جاری و تسویه‌شدهٔ هر عضو */}
                    <td className="px-4 py-3">
                      {row.loanCounts.active === 0 && row.loanCounts.paid === 0 ? (
                        <span className="text-xs text-zinc-400">—</span>
                      ) : (
                        <span className="flex flex-wrap items-center gap-1.5">
                          {row.loanCounts.active > 0 && (
                            <span className="rounded-lg border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300">
                              {faNum(row.loanCounts.active)} جاری
                            </span>
                          )}
                          {row.loanCounts.paid > 0 && (
                            <span className="rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-400">
                              {faNum(row.loanCounts.paid)} تسویه‌شده
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {member.settled ? (
                        <span className="rounded-lg border border-emerald-200 px-2 py-0.5 text-[11px] text-emerald-700 dark:border-emerald-900 dark:text-emerald-400">
                          تسویه‌شده
                        </span>
                      ) : member.shareDueExempt === true ? (
                        /* جلسهٔ ۱۰۰ — اعضای معاف از پرداخت ثابت (مثل خاطره) هرگز
                            عقب‌افتاده حساب نمی‌شوند */
                        <span className="rounded-lg border border-violet-200 px-2 py-0.5 text-[11px] text-violet-700 dark:border-violet-900 dark:text-violet-400">
                          معاف
                        </span>
                      ) : due?.overdue ? (
                        /* جلسهٔ ۱۰۳ — طبق درخواست کاربر «کم‌پرداخت کل» حذف شد؛
                            عقب‌افتاده فقط برای پرداخت‌نکردن سهم ماه جاری است */
                        <span className="rounded-lg border border-red-200 px-2 py-0.5 text-[11px] text-red-600 dark:border-red-900 dark:text-red-400">
                          عقب‌افتاده
                        </span>
                      ) : (
                        <span className="rounded-lg border border-zinc-200 px-2 py-0.5 text-[11px] text-zinc-500 dark:border-zinc-800">
                          در جریان
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {/* جلسهٔ ۸۷ — ردیف جمع کل ستون‌های عددی */}
            {totals && (
              <tfoot>
                <tr className="border-t-2 border-zinc-300 bg-zinc-100 text-xs font-bold dark:border-zinc-700 dark:bg-zinc-900">
                  <td className="px-4 py-3">
                    جمع {faNum(totals.counted)} عضو
                  </td>
                  <td className="px-4 py-3">{toMoney(totals.credit)}</td>
                  <td className="px-4 py-3">{toMoney(totals.left)}</td>
                  <td className="px-4 py-3">{toMoney(totals.debt)}</td>
                  <td
                    className={`px-4 py-3 ${
                      totals.net < 0
                        ? "text-amber-700 dark:text-amber-400"
                        : "text-emerald-700 dark:text-emerald-400"
                    }`}
                  >
                    {toMoney(totals.net)}
                  </td>
                  <td className="px-4 py-3 text-[11px]">
                    {faNum(totals.activeLoans)} جاری · {faNum(totals.settledLoans)} تسویه‌شده
                  </td>
                  <td className="px-4 py-3" />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
        </>
      )}
    </div>
  );
}
