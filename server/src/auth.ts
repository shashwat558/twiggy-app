import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, schema } from "./db/client.js";
import { CommerceError } from "./lib/errors.js";

export type User = typeof schema.users.$inferSelect;

const secret = () => {
  const s = process.env.JWT_SECRET;
  if (!s || s.length < 16) throw new Error("JWT_SECRET must be set (16+ chars)");
  return new TextEncoder().encode(s);
};

export const hashPassword = (password: string) => bcrypt.hash(password, 10);
export const verifyPassword = (password: string, hash: string) => bcrypt.compare(password, hash);

export async function signToken(userId: string, ttl = "7d") {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setIssuer("twiggy")
    .setExpirationTime(ttl)
    .sign(secret());
}

export async function userFromToken(token: string | undefined | null): Promise<User> {
  if (!token) throw new CommerceError("unauthorized", "Missing bearer token");
  let sub: string | undefined;
  try {
    const { payload } = await jwtVerify(token, secret(), { issuer: "twiggy", algorithms: ["HS256"] });
    sub = payload.sub;
  } catch {
    throw new CommerceError("unauthorized", "Invalid or expired token");
  }
  if (!sub) throw new CommerceError("unauthorized", "Invalid token");
  const [user] = await db.select().from(schema.users).where(eq(schema.users.id, sub));
  if (!user) throw new CommerceError("unauthorized", "User no longer exists");
  return user;
}

export function bearer(header: string | undefined | null) {
  if (!header) return null;
  const m = header.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : null;
}

export function publicProfile(u: User) {
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    diet: u.diet,
    allergens: u.allergens,
    budget: u.budget,
    city: u.city,
    address: u.addressLine,
  };
}
