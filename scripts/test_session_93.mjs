// تست جلسه ۹۳ — «فیلد جنسیت ثبت‌نام + استفاده در رکورد عضو خودکار»
// سطح سرور: ثبت‌نام با gender=female → تایید → رکورد عضو با جنسیت زن؛ male → مرد؛
// بدون gender (کلاینت قدیمی) → پیش‌فرض مرد. اجرا:
//   npm run build && npx next start -p 3100 &   سپس:   node scripts/test_session_93.mjs
const PASS = { n: 0 };
const FAIL = { n: 0 };
function chk(name, cond, extra = "") {
  if (cond) {
    PASS.n++;
    console.log(`PASS  ${name}`);
  } else {
    FAIL.n++;
    console.log(`FAIL  ${name}  ${extra}`);
  }
}

const BASE = process.env.BASE_URL ?? "http://localhost:3100";

async function api(path, init = {}) {
  const res = await fetch(BASE + path, {
    ...init,
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
  let body = null;
  try {
    body = await res.json();
  } catch {}
  return { status: res.status, body, headers: res.headers };
}

async function adminCookie() {
  for (const password of ["", "Admin@12345"]) {
    const login = await api("/api/auth/login", {
      method: "POST",
      body: JSON.stringify({ username: "admin", password }),
    });
    const cookie = (login.headers.get("set-cookie") ?? "").split(";")[0];
    if (login.status === 200 && cookie) return cookie;
  }
  return null;
}

async function registerAndApprove(auth, stamp, gender) {
  const reg = await api("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      username: stamp,
      password: "Test@123",
      fullName: `آزمایش جنسیت ${stamp}`,
      phone: "091200000094",
      ...(gender ? { gender } : {}),
    }),
  });
  if (reg.status !== 201) return { error: JSON.stringify(reg.body) };
  const regs = await api("/api/admin/registrations", { headers: auth });
  const entry = (regs.body?.pending ?? []).find((e) => e.username === stamp);
  if (!entry) return { error: "pending entry not found" };
  const approve = await api("/api/admin/registrations", {
    method: "POST",
    headers: auth,
    body: JSON.stringify({ userId: entry.userId, action: "approve" }),
  });
  if (approve.status !== 200) return { error: "approve failed" };
  const users = (await api("/api/admin/users", { headers: auth })).body?.users ?? [];
  const user = users.find((u) => u.username === stamp);
  const members = (await api("/api/bank/members", { headers: auth })).body ?? [];
  const record = members.find((m) => m.id === user?.memberId);
  return { user, record };
}

async function main() {
  console.log("== تست سرور جلسه ۹۳ (فیلد جنسیت ثبت‌نام) ==");

  const auth = { Cookie: (await adminCookie()) ?? "" };
  chk("ورود ادمین موفق", !!auth.Cookie);

  const stamp = `t93${Date.now() % 100000}`;

  // ۱) زن
  const f = await registerAndApprove(auth, `${stamp}f`, "female");
  chk("ثبت‌نام زن + تایید موفق", !f.error, f.error ?? "");
  chk("رکورد عضو با جنسیت زن ساخته شد", f.record?.gender === "female", JSON.stringify(f.record?.gender));
  chk("کاربر به رکورد عضو وصل شد", typeof f.user?.memberId === "string" && !!f.user.memberId);

  // ۲) مرد
  const m = await registerAndApprove(auth, `${stamp}m`, "male");
  chk("ثبت‌نام مرد + تایید موفق", !m.error, m.error ?? "");
  chk("رکورد عضو با جنسیت مرد ساخته شد", m.record?.gender === "male", JSON.stringify(m.record?.gender));

  // ۳) بدون جنسیت (سازگاری با کلاینت قدیمی) → پیش‌فرض مرد
  const d = await registerAndApprove(auth, `${stamp}d`, null);
  chk("ثبت‌نام بدون جنسیت + تایید موفق", !d.error, d.error ?? "");
  chk("رکورد عضو بدون جنسیت، پیش‌فرض مرد", d.record?.gender === "male", JSON.stringify(d.record?.gender));

  // ۴) ثبت‌نام بدون انتخاب جنسیت از فرم جدید باید ۴۰۰ بگیرد؟ — نه؛ API level اختیاری است
  //    (اعتبارسنجی اجباری در UI انجام می‌شود؛ سازگاری API حفظ شده)

  // پاک‌سازی
  for (const r of [f, m, d]) {
    if (r.user?.id) {
      await api(`/api/admin/users/${r.user.id}`, { method: "DELETE", headers: auth });
    }
  }

  console.log(`\nPASS=${PASS.n} FAIL=${FAIL.n}`);
  process.exit(FAIL.n > 0 ? 1 : 0);
}

main().catch((e) => {
  console.error("CRASH", e);
  process.exit(1);
});
