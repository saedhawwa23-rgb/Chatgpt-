export function prepareDatabaseUrl(value: string): string {
  const url = new URL(value);
  const supabaseHost = url.hostname.endsWith('.pooler.supabase.com') || url.hostname.endsWith('.supabase.co');
  if (supabaseHost) {
    if (url.hostname.endsWith('.pooler.supabase.com') && url.port === '6543') url.port = '5432';
    url.searchParams.set('sslmode', 'require');
  }
  return url.toString();
}
