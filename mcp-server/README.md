# Swadyum OS MCP Server

Model Context Protocol (MCP) server for AI-assisted store operations across Swadyum (orders, Velocity shipping, GST invoices, inventory Delta logs, coupons, unified CRM tags, WhatsApp templates, workflows, and review moderation).

## Prerequisites

- Node.js 18+
- Dependencies installed in `mcp-server/` (`npm install`)
- Supabase service-role credentials (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) — automatically loads `mcp-server/.env` or falls back to `../backend/.env`.
- Optional (recommended): A scoped `SWADYUM_API_KEY` (`swk_live_...`) generated from **Admin → Settings → API Keys & MCP**.

## Environment Variables

| Variable | Required | Description |
| --- | --- | --- |
| `SUPABASE_URL` | Yes | Supabase project URL (`https://...supabase.co`) |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key (server-side only) |
| `SWADYUM_API_KEY` | Recommended | Scoped `swk_live_...` API key verified via SHA-256 against `admin_api_keys`. When set, expired, revoked, or under-scoped keys are rejected. |
| `SWADYUM_API_BASE_URL` | Optional | Express backend base URL (defaults to `http://localhost:4000/api`) |
| `SWADYUM_API_BEARER_TOKEN` | Optional | Admin JWT for live Express shipping dispatch via `ship_order_one_click` |
| `CREDENTIAL_ENCRYPTION_KEY` | Optional | AES-256-GCM key matching `backend/.env` to decrypt Vault credentials directly |

## Client Configuration (Claude Desktop / Cursor / Antigravity)

Add the following entry to your MCP client configuration (also copyable from **Admin → Settings → API Keys & MCP**):

```json
{
  "mcpServers": {
    "swadyum": {
      "command": "node",
      "args": [
        "d:\\codex and antigravity\\Swadyum website\\mcp-server\\index.js"
      ],
      "env": {
        "SWADYUM_API_KEY": "swk_live_paste_your_scoped_key_here",
        "SUPABASE_URL": "https://your-project.supabase.co",
        "SUPABASE_SERVICE_ROLE_KEY": "your-service-role-key",
        "SWADYUM_API_BASE_URL": "http://localhost:4000/api"
      }
    }
  }
}
```

## Audit Trail

Every tool invocation (success or failure) is automatically recorded in `admin_audit_logs` with `actor_type = 'mcp'` and `action = 'mcp.tool.<tool_name>'`.

## Registered Tools (14)

| # | Tool Name | Required Scope | Purpose |
| --- | --- | --- | --- |
| 1 | `get_dashboard_pulse` | `analytics:read` | Orders by status, paid revenue, low-stock variants, unread chats, pending deletions |
| 2 | `list_orders` | `orders:read` | Paginated, filterable order list |
| 3 | `get_order_details` | `orders:read` | Full order with `order_items`, `shipments`, `invoices`, and entity tags |
| 4 | `ship_order_one_click` | `shipping:write` | Dispatches Velocity forward shipment via Express API or queues workflow |
| 5 | `update_order_status` | `orders:write` | Validates status enum and appends timestamped `tracking_history` entry |
| 6 | `generate_gst_invoice` | `orders:write` | Computes CGST+SGST vs IGST or Bill of Supply from `store_settings` and upserts `invoices` |
| 7 | `list_products_and_stock` | `catalog:read` | Lists products, variants, prices, stock, reserved, and available counts |
| 8 | `adjust_variant_stock` | `inventory:write` | Inserts `inventory_logs` delta so Postgres triggers update stock atomically |
| 9 | `upsert_coupon` | `catalog:write` | Creates/updates smart coupons (`min_cart_value`, `usage_limit`, `max_discount`, `first_order_only`, `per_user_limit`, `free_shipping`, `show_on_checkout`) |
| 10 | `search_unified_contacts` | `crm:read` | Searches `profiles` and `whatsapp_chats` with merged colored tags |
| 11 | `tag_entity` | `crm:write` | Attaches or removes colored tags on `contact`, `order`, or `chat` |
| 12 | `send_whatsapp_template` | `whatsapp:send` | Sends approved Meta WhatsApp template message & logs to `communication_logs` |
| 13 | `trigger_workflow` | `workflows:manage` | Inserts idempotent `automation_events` and enrolls matching `Active` automations |
| 14 | `moderate_reviews` | `catalog:write` | Approves, features, or posts official `admin_reply` on `product_reviews` |
