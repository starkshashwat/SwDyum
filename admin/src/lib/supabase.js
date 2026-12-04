import { createClient } from '@supabase/supabase-js';

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://ceuznnboztasukqnwrcq.supabase.co';
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNldXpubmJvenRhc3VrcW53cmNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTE1MjcsImV4cCI6MjExMTk2NzUyN30.4JtZV51OzLDmTrkow2bABdOmrZwYbY0akdjFwKFS9yM';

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
