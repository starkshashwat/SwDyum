#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { registerSwadyumTools } from './tools.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load mcp-server/.env first, then fallback to ../backend/.env without overriding existing env vars
const localEnvPath = path.resolve(__dirname, '.env');
const backendEnvPath = path.resolve(__dirname, '../backend/.env');

if (fs.existsSync(localEnvPath)) {
  dotenv.config({ path: localEnvPath, override: false });
}
if (fs.existsSync(backendEnvPath)) {
  dotenv.config({ path: backendEnvPath, override: false });
}

const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseServiceKey) {
  console.error(
    '[swadyum-mcp] Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY. ' +
      'Provide them in mcpServer env or backend/.env.'
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseServiceKey, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const server = new McpServer({
  name: 'swadyum-os',
  version: '1.0.0',
});

registerSwadyumTools(server, supabase);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('[swadyum-mcp] Swadyum OS MCP Server running over stdio (14 tools registered).');
}

main().catch((err) => {
  console.error('[swadyum-mcp] Fatal startup error:', err);
  process.exit(1);
});
