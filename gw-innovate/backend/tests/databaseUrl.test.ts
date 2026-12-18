import { describe, expect, it } from 'vitest';
import { prepareDatabaseUrl } from '../src/databaseUrl.js';

describe('prepareDatabaseUrl', () => {
  it('switches Supabase transaction pooler connections to session mode and requires TLS', () => {
    const result = new URL(prepareDatabaseUrl('postgresql://user:secret@aws-0-us-east-1.pooler.supabase.com:6543/postgres'));
    expect(result.port).toBe('5432');
    expect(result.searchParams.get('sslmode')).toBe('require');
    expect(result.username).toBe('user');
    expect(result.password).toBe('secret');
  });

  it('preserves other hosts, ports, and query parameters', () => {
    const result = new URL(prepareDatabaseUrl('postgresql://user:secret@db.example.com:5432/app?application_name=gw'));
    expect(result.port).toBe('5432');
    expect(result.searchParams.get('application_name')).toBe('gw');
    expect(result.searchParams.has('sslmode')).toBe(false);
  });
});
