import type { Context, Next } from "hono";

export type AuthInfo = {
  role: "admin" | "merchant";
  merchantId?: string;
};

// ponytail: flat env key check, no DB-backed keys. add DB key store if multi-merchant key rotation is needed.
export function verifyApiKey(key: string): AuthInfo | null {
  const adminKey = process.env.ADMIN_API_KEY ?? "sk_admin_suitrustpay_dev";
  if (key === adminKey) {
    return { role: "admin" };
  }
  const merchantKey = process.env.MERCHANT_API_KEY ?? "sk_test_hackathon";
  if (key === merchantKey) {
    return { role: "merchant" };
  }
  return null;
}

export function requireAuth() {
  return async (c: Context, next: Next) => {
    const header = c.req.header("authorization");
    if (!header || !header.startsWith("Bearer ")) {
      return c.json({ message: "Invalid or missing API key" }, 401);
    }
    const key = header.slice(7);
    const info = verifyApiKey(key);
    if (!info) {
      return c.json({ message: "Invalid or missing API key" }, 401);
    }
    c.set("auth", info);
    await next();
  };
}

export function requireAdmin() {
  return async (c: Context, next: Next) => {
    const header = c.req.header("authorization");
    if (!header || !header.startsWith("Bearer ")) {
      return c.json({ message: "Invalid or missing API key" }, 401);
    }
    const key = header.slice(7);
    const info = verifyApiKey(key);
    if (!info) {
      return c.json({ message: "Invalid or missing API key" }, 401);
    }
    if (info.role !== "admin") {
      return c.json({ message: "Admin access required" }, 403);
    }
    c.set("auth", info);
    await next();
  };
}
