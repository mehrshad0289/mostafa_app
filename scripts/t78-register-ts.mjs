// ثبت هوک رزولوشن TS برای تست جلسه ۷۸ — اجرا:
// node --import ./scripts/t78-register-ts.mjs scripts/test_session_78.mjs all
import { register } from "node:module";

register(new URL("./t78-ts-resolve.mjs", import.meta.url));
