"use client";

/**
 * خواندن و فشرده‌سازی عکس رسید در سمت کلاینت — مشترک میان پنل عضو
 * (DashboardView) و فرم پرداخت مدیر (LoansTab، جلسه ۷۹).
 * همهٔ فرمت‌های عکس (image/*) پذیرفته می‌شوند؛ عکس‌های بزرگ خودکار فشرده می‌شوند
 * تا زیر سقف حدود ۲ مگابایت بمانند.
 */
import {
  RECEIPT_COMPRESS_THRESHOLD_BYTES,
  RECEIPT_MAX_CHARS,
  RECEIPT_RAW_MAX_BYTES,
} from "@/lib/bank";

/** خواندن فایل به‌صورت data URL */
function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("خواندن فایل ناموفق بود."));
    reader.readAsDataURL(file);
  });
}

/**
 * فشرده‌سازی خودکار عکس‌های بزرگ با canvas — همهٔ فرمت‌هایی که مرورگر
 * می‌شناسد (jpg/png/webp/gif/bmp/heic سافاری و…) پشتیبانی می‌شوند.
 */
function compressToDataUrl(file: File, maxDim: number, quality: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth, img.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("canvas");
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const out = canvas.toDataURL("image/jpeg", quality);
        resolve(out);
      } catch (e) {
        reject(e instanceof Error ? e : new Error("فشرده‌سازی عکس ناموفق بود."));
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("این فایل به‌عنوان عکس خوانده نشد؛ عکس دیگری انتخاب کنید یا توضیح را بنویسید."));
    };
    img.src = url;
  });
}

/**
 * خواندن عکس رسید — عکس‌های بزرگ به‌صورت خودکار فشرده می‌شوند تا زیر سقف
 * حدود ۲ مگابایت بمانند (اول ۱۹۲۰px/۰٫۹، بعد ۱۶۰۰px/۰٫۸۵).
 */
export async function readReceipt(file: File): Promise<string> {
  if (file.size > RECEIPT_RAW_MAX_BYTES) {
    throw new Error("حجم عکس رسید خیلی بزرگ است (حداکثر ۲۰ مگابایت).");
  }
  if (file.size <= RECEIPT_COMPRESS_THRESHOLD_BYTES) {
    const dataUrl = await fileToDataUrl(file);
    if (!dataUrl.startsWith("data:image/")) {
      throw new Error("فرمت عکس رسید معتبر نیست؛ فقط فایل عکس قابل بارگذاری است.");
    }
    if (dataUrl.length <= RECEIPT_MAX_CHARS) return dataUrl;
  }
  for (const [maxDim, quality] of [
    [1920, 0.9],
    [1600, 0.85],
  ] as const) {
    const compressed = await compressToDataUrl(file, maxDim, quality);
    if (compressed.startsWith("data:image/") && compressed.length <= RECEIPT_MAX_CHARS) {
      return compressed;
    }
  }
  throw new Error("حجم عکس رسید باید کمتر از حدود ۲ مگابایت باشد؛ عکس کوچک‌تری انتخاب کنید.");
}

/**
 * انتخاب و خواندن فایل رسید در کنترل «آپلود فایل» — خطا به onError داده می‌شود
 * و در موفقیت setter با data URL صدا می‌خورد.
 */
export async function pickReceipt(
  file: File | undefined,
  setter: (v: string) => void,
  onError: (message: string) => void,
): Promise<void> {
  if (!file) return;
  onError("");
  try {
    setter(await readReceipt(file));
  } catch (e) {
    onError(e instanceof Error ? e.message : "خواندن فایل ناموفق بود.");
  }
}
