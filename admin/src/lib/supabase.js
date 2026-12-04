import { createClient } from '@supabase/supabase-js';

const DEFAULT_SUPABASE_URL = 'https://ceuznnboztasukqnwrcq.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNldXpubmJvenRhc3VrcW53cmNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTE1MjcsImV4cCI6MjExMTk2NzUyN30.4JtZV51OzLDmTrkow2bABdOmrZwYbY0akdjFwKFS9yM';

function extractProjectRefFromUrl(url) {
  const match = String(url || '').match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
  return match ? match[1] : null;
}

function extractProjectRefFromJwt(token) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3) return null;
    const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    return payload?.ref || null;
  } catch {
    return null;
  }
}

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL;
const envKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
const urlRef = extractProjectRefFromUrl(supabaseUrl);
const keyRef = extractProjectRefFromJwt(envKey);
const defaultRef = extractProjectRefFromUrl(DEFAULT_SUPABASE_URL);

let supabaseAnonKey = envKey || DEFAULT_SUPABASE_ANON_KEY;
if (envKey && urlRef && keyRef && urlRef !== keyRef && urlRef === defaultRef) {
  console.warn(
    `[supabase] Stale VITE_SUPABASE_ANON_KEY (ref "${keyRef}") does not match VITE_SUPABASE_URL (ref "${urlRef}"). Falling back to default anon key for "${urlRef}".`
  );
  supabaseAnonKey = DEFAULT_SUPABASE_ANON_KEY;
}

/**
 * Persist admin auth tokens in localStorage for 30-day session continuity
 * alongside trusted-IP 2FA enforcement.
 */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: typeof window !== 'undefined' ? window.localStorage : undefined,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});
