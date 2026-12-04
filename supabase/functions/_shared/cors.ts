const DEFAULT_DEV_ORIGINS = [
  "http://localhost:8443",
  "http://localhost:5173",
  "http://127.0.0.1:8443",
];

function parseOriginList(raw: string | undefined | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((o) => o.trim().replace(/\/+$/, ""))
    .filter(Boolean);
}

export function getAllowedOrigins(): string[] {
  const configured = parseOriginList(Deno.env.get("ALLOWED_ORIGINS"));
  const base = configured.length > 0 ? configured : DEFAULT_DEV_ORIGINS;
  const extras = [
    ...parseOriginList(Deno.env.get("SITE_URL")),
    ...parseOriginList(Deno.env.get("ADMIN_URL")),
  ];
  return Array.from(new Set([...base, ...extras]));
}

export function getCorsHeaders(
  reqOrOrigin: Request | string | null,
  extraAllowHeaders: string[] = []
): Record<string, string> {
  const rawOrigin =
    typeof reqOrOrigin === "string" || reqOrOrigin === null
      ? reqOrOrigin
      : reqOrOrigin.headers.get("Origin");

  const normalizedOrigin = rawOrigin ? rawOrigin.trim().replace(/\/+$/, "") : null;
  const allowedOrigins = getAllowedOrigins();

  const allowHeaders = Array.from(
    new Set([
      "authorization",
      "x-client-info",
      "apikey",
      "content-type",
      ...extraAllowHeaders.map((h) => h.toLowerCase()),
    ])
  ).join(", ");

  const headers: Record<string, string> = {
    "Access-Control-Allow-Headers": allowHeaders,
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
    "Vary": "Origin",
  };

  if (normalizedOrigin && allowedOrigins.includes(normalizedOrigin)) {
    headers["Access-Control-Allow-Origin"] = normalizedOrigin;
  }

  return headers;
}
