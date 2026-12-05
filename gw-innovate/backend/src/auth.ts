import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { jwtVerify, SignJWT } from 'jose';
import { AuthUser } from './types.js';
import { Person } from './repository.js';
const scrypt = promisify(scryptCallback);
const secret = () => {
  const configured = process.env.GW_JWT_SECRET?.trim();
  if (!configured || configured.length < 32) throw new Error('GW_JWT_SECRET must be configured with at least 32 characters');
  return new TextEncoder().encode(configured);
};

export async function hashPassword(password: string) { const salt = randomBytes(16).toString('hex'); const derived = await scrypt(password, salt, 64) as Buffer; return `scrypt$${salt}$${derived.toString('hex')}`; }
export async function verifyPassword(password: string, encoded: string) { const [, salt, expected] = encoded.split('$'); if (!salt || !expected) return false; const actual = await scrypt(password, salt, 64) as Buffer; return timingSafeEqual(actual, Buffer.from(expected, 'hex')); }
export async function issueToken(person: Person) { return new SignJWT({ email: person.email, name: person.name, roles: person.roles, approvalLevel: person.approvalLevel }).setProtectedHeader({ alg: 'HS256' }).setSubject(person.id).setIssuedAt().setExpirationTime('8h').sign(secret()); }
export async function verifyToken(token: string): Promise<AuthUser> { const verified = await jwtVerify(token, secret()); return { id: verified.payload.sub!, email: String(verified.payload.email), name: String(verified.payload.name), roles: (verified.payload.roles as string[]) ?? [], approvalLevel: Number(verified.payload.approvalLevel ?? 0) }; }
