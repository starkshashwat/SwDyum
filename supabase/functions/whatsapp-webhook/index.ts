// Setup type definitions for built-in Supabase Runtime APIs
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

// ─── Webhook signature verification ──────────────────────────────────────────
// Meta signs every POST with X-Hub-Signature-256 = "sha256=" + HMAC-SHA256 of
// the RAW request body keyed with the app secret. Without this check anyone
// who knows the function URL can forge inbound customer messages.
async function verifyMetaSignature(rawBody: string, signatureHeader: string | null): Promise<boolean> {
  const appSecret = Deno.env.get("WHATSAPP_APP_SECRET") || Deno.env.get("META_APP_SECRET") || "";
  if (!appSecret) {
    // Fail closed: an unconfigured secret must not mean "accept everything".
    console.error("WHATSAPP_APP_SECRET is not configured; rejecting webhook POST.");
    return false;
  }
  if (!signatureHeader || !signatureHeader.startsWith("sha256=")) return false;

  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const expected = Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0")).join("");
  const provided = signatureHeader.slice("sha256=".length);
  if (expected.length !== provided.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  return diff === 0;
}

async function processMedia(mediaId: string, supabase: any): Promise<{ mediaPath: string; mimeType: string } | null> {
  try {
    const WHATSAPP_API_TOKEN = Deno.env.get("WHATSAPP_ACCESS_TOKEN") || Deno.env.get("WHATSAPP_API_TOKEN");
    if (!WHATSAPP_API_TOKEN) {
      console.error("Missing WHATSAPP_ACCESS_TOKEN / WHATSAPP_API_TOKEN");
      return null;
    }

    // 1. Fetch media metadata (URL) from Meta
    const metaRes = await fetch(`https://graph.facebook.com/v19.0/${mediaId}`, {
      headers: { Authorization: `Bearer ${WHATSAPP_API_TOKEN}` },
    });
    
    if (!metaRes.ok) {
      console.error("Failed to fetch media metadata:", await metaRes.text());
      return null;
    }
    
    const metaData = await metaRes.json();
    const mediaUrl = metaData.url;
    const mimeType = metaData.mime_type || "application/octet-stream";

    // 2. Download actual binary from Meta
    const mediaRes = await fetch(mediaUrl, {
      headers: { Authorization: `Bearer ${WHATSAPP_API_TOKEN}` },
    });
    
    if (!mediaRes.ok) {
      console.error("Failed to download media binary:", await mediaRes.text());
      return null;
    }
    
    const arrayBuffer = await mediaRes.arrayBuffer();

    // 3. Upload to Supabase 'whatsapp_media' private bucket
    let fileExt = 'bin';
    if (mimeType.includes('jpeg')) fileExt = 'jpg';
    else if (mimeType.includes('png')) fileExt = 'png';
    else if (mimeType.includes('webp')) fileExt = 'webp';
    else if (mimeType.includes('pdf')) fileExt = 'pdf';
    else if (mimeType.includes('audio')) fileExt = 'mp3';
    else if (mimeType.includes('video')) fileExt = 'mp4';
    else fileExt = (mimeType.split('/')[1] || 'bin').split(';')[0];

    const filePath = `inbound/${crypto.randomUUID()}.${fileExt}`;

    const { error } = await supabase.storage
      .from('whatsapp_media')
      .upload(filePath, arrayBuffer, {
        contentType: mimeType,
      });

    if (error) {
      console.error("Supabase storage upload error:", error);
      return null;
    }

    return { mediaPath: filePath, mimeType };
  } catch (err) {
    console.error("Media processing error:", err);
    return null;
  }
}

export default {
  async fetch(req: Request) {
    const url = new URL(req.url);
    const method = req.method;

    console.log(`Received request: ${method} ${url.pathname}`);

    // 1. Handle GET requests (Webhook Verification from Meta)
    if (method === "GET") {
      const mode = url.searchParams.get("hub.mode");
      const token = url.searchParams.get("hub.verify_token");
      const challenge = url.searchParams.get("hub.challenge");

      const VERIFY_TOKEN = Deno.env.get("VERIFY_TOKEN");

      if (!VERIFY_TOKEN) {
        console.error("VERIFY_TOKEN env var is not configured; refusing webhook verification.");
        return new Response("Forbidden", { status: 403 });
      }

      if (mode === "subscribe" && token === VERIFY_TOKEN) {
        console.log("WEBHOOK_VERIFIED successfully.");
        return new Response(challenge, {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        });
      } else {
        console.error("Verification failed: Token mismatch or invalid mode.");
        return new Response("Forbidden", { status: 403 });
      }
    }

    // 2. Handle POST requests (Actual WhatsApp Webhook Events)
    if (method === "POST") {
      try {
        const rawBody = await req.text();
        const signatureValid = await verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"));
        if (!signatureValid) {
          return new Response("Invalid signature", { status: 401 });
        }
        const body = JSON.parse(rawBody);
        console.log("Received WhatsApp Webhook event:", JSON.stringify(body, null, 2));

        const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
        const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
        const supabase = createClient(supabaseUrl, supabaseServiceKey);

        const entry = body.entry?.[0];
        const change = entry?.changes?.[0];
        const value = change?.value;

        // Handle message status updates (sent, delivered, read, failed)
        if (value && Array.isArray(value.statuses)) {
          for (const statusObj of value.statuses) {
            const metaMessageId = statusObj?.id;
            const msgStatus = statusObj?.status;
            if (!metaMessageId || !["sent", "delivered", "read", "failed"].includes(msgStatus)) {
              continue;
            }

            const eventTs = statusObj.timestamp
              ? new Date(Number(statusObj.timestamp) * 1000).toISOString()
              : new Date().toISOString();

            const updatePayload: Record<string, unknown> = { status: msgStatus };
            if (msgStatus === "delivered") updatePayload.delivered_at = eventTs;
            if (msgStatus === "read") updatePayload.read_at = eventTs;

            const { error: statusErr } = await supabase
              .from("whatsapp_messages")
              .update(updatePayload)
              .eq("meta_message_id", metaMessageId);

            if (statusErr) {
              console.error(`Failed to update status for ${metaMessageId}:`, statusErr);
            } else {
              console.log(`Status update applied: ${metaMessageId} -> ${msgStatus}`);
            }
          }
        }

        if (value && value.messages && Array.isArray(value.messages)) {
          for (const message of value.messages) {
            const messageId = message.id || null;
            const rawPhone = message.from || message.from_user_id || "Unknown";
            const senderPhone = rawPhone.replace(/\D/g, '');
            
            const contact = value.contacts?.find((c: any) => c.wa_id === rawPhone || c.wa_id === senderPhone) || value.contacts?.[0];
            const senderName = contact?.profile?.name || "Unknown Sender";
            const messageType = message.type || "text";
            let messageBody = "";
            let mediaPath: string | null = null;
            let mediaMime: string | null = null;
            let mediaFilename: string | null = null;
            let caption: string | null = null;
            let interactivePayload: any = null;

            if (messageType === "text") {
              messageBody = message.text?.body || "";
            } else if (messageType === "interactive") {
              interactivePayload = message.interactive || null;
              messageBody = message.interactive?.button_reply?.title || message.interactive?.list_reply?.title || "[Interactive]";
            } else if (messageType === "button") {
              messageBody = message.button?.text || "[Button]";
            } else if (["image", "document", "audio", "video", "sticker"].includes(messageType)) {
              const mediaObj = message[messageType];
              caption = mediaObj?.caption || null;
              mediaMime = mediaObj?.mime_type || null;
              mediaFilename = mediaObj?.filename || null;
              messageBody = `[${messageType.toUpperCase()} MEDIA]`;
              if (caption) {
                messageBody += `\nCaption: ${caption}`;
              }
              if (mediaObj?.id) {
                const uploaded = await processMedia(mediaObj.id, supabase);
                if (uploaded) {
                  mediaPath = uploaded.mediaPath;
                  if (!mediaMime) mediaMime = uploaded.mimeType;
                }
              }
            } else {
              messageBody = `[${messageType} message]`;
            }

            // Insert parsed message into database
            const { error } = await supabase
              .from("whatsapp_messages")
              .insert({
                sender_phone: senderPhone,
                sender_name: senderName,
                message_body: messageBody,
                direction: "inbound",
                message_type: messageType,
                raw_payload: body,
                media_path: mediaPath,
                media_mime: mediaMime,
                media_filename: mediaFilename,
                caption,
                meta_message_id: messageId,
                interactive_payload: interactivePayload,
                status: 'received'
              });

            if (error) {
              console.error("Database Insert Error:", error);
            } else {
              console.log(`Saved inbound message from ${senderName} (${senderPhone}) to database.`);
            }
          }
        }

        return new Response(JSON.stringify({ status: "success" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      } catch (err) {
        console.error("Error processing POST request:", err);
        return new Response(JSON.stringify({ error: err.message }), {
          status: 400,
          headers: { "Content-Type": "application/json" },
        });
      }
    }

    // 3. Handle unsupported methods
    return new Response("Method Not Allowed", { status: 405 });
  }
};
