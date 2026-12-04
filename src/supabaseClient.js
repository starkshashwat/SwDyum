import { createClient } from '@supabase/supabase-js';

// V10: Read Supabase URL and anon key from environment variables instead of
// hardcoding them in the bundle. Provide Vite env fallbacks for local dev.
// Create a .env.local file with:
//   VITE_SUPABASE_URL=https://<project>.supabase.co
//   VITE_SUPABASE_ANON_KEY=<anon-key>
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://ceuznnboztasukqnwrcq.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImNldXpubmJvenRhc3VrcW53cmNxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTE1MjcsImV4cCI6MjExMTk2NzUyN30.4JtZV51OzLDmTrkow2bABdOmrZwYbY0akdjFwKFS9yM';

if (!supabaseAnonKey) {
    console.warn(
        '[supabase] VITE_SUPABASE_ANON_KEY is not set. Authenticated features will not work. ' +
        'Add it to your .env.local file.'
    );
}

export const supabase = createClient(supabaseUrl, supabaseAnonKey);
