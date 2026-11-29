// هوک رزولوشن برای اجرای تست‌های Node روی فایل‌های TS پروژه بدون افزودن وابسته‌گی
// (فایل‌های lib/*.ts ایمپورت بدون پسوند دارند؛ Node ESM پسوند را حدس نمی‌زند)
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

export async function resolve(specifier, context, next) {
  try {
    return await next(specifier, context);
  } catch (err) {
    if (specifier.startsWith(".") && context.parentURL) {
      const parentDir = new URL(".", context.parentURL);
      for (const ext of [".ts", ".tsx", ".mts"]) {
        const candidate = new URL(specifier + ext, parentDir);
        if (existsSync(fileURLToPath(candidate))) {
          return {
            url: candidate.href,
            shortCircuit: true,
            format: "module-typescript",
          };
        }
      }
    }
    throw err;
  }
}
