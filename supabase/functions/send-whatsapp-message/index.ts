// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { getCorsHeaders } from "../_shared/cors.ts";

const SUPPORTED_TYPES = new Set([
  "text",
  "image",
  "video",
  "audio",
  "document",
  "interactive",
  "template",
]);

const MEDIA_TYPES = new Set(["image", "video", "audio", "document"]);

// ─── Authentication ──────────────────────────────────────────────────────────
// This function sends messages AS the business. config.toml disables the
// platform JWT gate (verify_jwt = false), so authorization is enforced here.
// Accepted callers:
//   1. The service-role key — internal edge-function calls (e.g. the razorpay
//      payment notifier invoking this function server-side).
//   2. A valid user JWT whose profiles.role is Admin or Editor (admin panel).
async function isAuthorizedCaller(req: Request): Promise<boolean> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const callerToken = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!callerToken || !supabaseUrl || !anonKey) return false;

  // Internal service-role call (another edge function)
  if (serviceKey && callerToken === serviceKey) return true;

  // User JWT — resolve the caller and require an admin-capable role
  const userClient = createClient(
    supabaseUrl,
    anonKey,
    { global: { headers: { Authorization: `Bearer ${callerToken}` } } }
  );
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return false;

  const adminClient = createClient(supabaseUrl, serviceKey);
  const { data: profile } = await adminClient
    .from("profiles")
    .select("role")
    .eq("id", user.id)
    .maybeSingle();
  const roleStr = String(profile?.role || "").toLowerCase();
  return roleStr.includes("admin") || roleStr.includes("editor");
}

export default {
  async fetch(req: Request) {
    const cors = getCorsHeaders(req);

    // Handle CORS preflight
    if (req.method === "OPTIONS") {
      return new Response("ok", { headers: cors });
    }

    try {
      const body = await req.json();
      const {
        phone,
        message,
        type,
        messageType,
        template,
        mediaUrl,
        mediaPath,
        mediaMime,
        mediaFilename,
        caption,
        interactive,
        interactivePayload,
        interactive_payload,
      } = body;

      const resolvedType = String(messageType || type || "text").toLowerCase();

      if (!phone) {
        return new Response(JSON.stringify({ error: "Phone number is required" }), {
          status: 400,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }

      if (!SUPPORTED_TYPES.has(resolvedType)) {
        return new Response(JSON.stringify({ error: `Unsupported messageType: ${resolvedType}` }), {
          status: 400,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }

      if (!(await isAuthorizedCaller(req))) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...cors, "Content-Type": "application/json" },
        });
      }

      // Initialize Supabase Client
      const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
      const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
      const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey);

      const accessToken = Deno.env.get("WHATSAPP_ACCESS_TOKEN");
      const phoneNumberId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");

      const cleanPhone = String(phone).replace(/\D/g, '');
      const resolvedCaption = caption ?? (MEDIA_TYPES.has(resolvedType) ? message : undefined);
      const resolvedInteractive = interactive ?? interactivePayload ?? interactive_payload ?? null;

      let resolvedMediaUrl = mediaUrl || null;
      if (MEDIA_TYPES.has(resolvedType) && mediaPath) {
        const { data: signedData, error: signErr } = await supabaseAdmin.storage
          .from("whatsapp_media")
          .createSignedUrl(mediaPath, 3600);
        if (signErr || !signedData?.signedUrl) {
          throw new Error(`Failed to sign mediaPath: ${signErr?.message || "unknown error"}`);
        }
        resolvedMediaUrl = signedData.signedUrl;
      }

      let apiResponse: any = null;
      let mockSent = false;
      const payload: any = {
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: cleanPhone,
        type: resolvedType,
      };

      if (resolvedType === "text") {
        if (!message) throw new Error("Message text is required");
        payload.text = { body: message };
      } else if (resolvedType === "template") {
        if (!template) throw new Error("Template object is required");
        payload.template = template;
      } else if (resolvedType === "interactive") {
        if (!resolvedInteractive) throw new Error("Interactive payload is required");
        payload.interactive = resolvedInteractive;
      } else if (MEDIA_TYPES.has(resolvedType)) {
        if (!resolvedMediaUrl) throw new Error("mediaPath or mediaUrl is required for media types");
        payload[resolvedType] = { link: resolvedMediaUrl };
        if (resolvedCaption && resolvedType !== "audio") {
          payload[resolvedType].caption = resolvedCaption;
        }
        if (resolvedType === "document" && mediaFilename) {
          payload.document.filename = mediaFilename;
        }
      }

      // If credentials are set, call the actual Meta API
      if (accessToken && phoneNumberId) {
        console.log(`Sending real WhatsApp message to ${cleanPhone}`);
        const metaUrl = `https://graph.facebook.com/v19.0/${phoneNumberId}/messages`;

        const res = await fetch(metaUrl, {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
          body: JSON.stringify(payload),
        });

        apiResponse = await res.json();
        if (!res.ok) {
          return new Response(JSON.stringify({
            status: "error",
            error: apiResponse?.error?.message || "Failed to send WhatsApp message via Meta API"
          }), {
            status: 200,
            headers: { ...cors, "Content-Type": "application/json" },
          });
        }
      } else {
        console.log(`WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID is missing. Simulating sending to ${cleanPhone}`);
        mockSent = true;
      }

      const metaMessageId = apiResponse?.messages?.[0]?.id || null;

      // Write the outbound message to the database
      let dbMessageBody = message || resolvedCaption || "";
      if (resolvedType === "template") dbMessageBody = `[TEMPLATE: ${template.name}]`;
      else if (resolvedType === "interactive") dbMessageBody = resolvedInteractive?.body?.text || "[INTERACTIVE]";
      else if (MEDIA_TYPES.has(resolvedType)) dbMessageBody = `[${resolvedType.toUpperCase()}] ${resolvedCaption || mediaFilename || ""}`.trim();

      const { data, error } = await supabaseAdmin
        .from("whatsapp_messages")
        .insert({
          sender_phone: cleanPhone,
          sender_name: "Admin",
          message_body: dbMessageBody,
          message_type: resolvedType,
          direction: "outbound",
          status: "sent",
          media_path: mediaPath || null,
          media_mime: mediaMime || null,
          media_filename: mediaFilename || null,
          caption: resolvedCaption || null,
          meta_message_id: metaMessageId,
          interactive_payload: resolvedInteractive || null,
          raw_payload: apiResponse || { mock: true, sent: true, payload }
        })
        .select()
        .single();

      if (error) {
        throw error;
      }

      return new Response(JSON.stringify({
        status: "success",
        mock: mockSent,
        message: data
      }), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });

    } catch (err: any) {
      console.error("Error in send-whatsapp-message:", err);
      return new Response(JSON.stringify({ status: "error", error: err.message }), {
        status: 200,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }
  }
};
