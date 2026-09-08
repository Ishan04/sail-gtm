import { NextRequest, NextResponse } from "next/server";
import {
  looksLikeLinkedInAcceptance,
  processLinkedInAcceptanceEmail,
  validateInboundSecret,
} from "@/lib/linkedin-acceptance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 128 * 1024;

function noStoreJson(
  payload: Record<string, unknown>,
  status = 200,
) {
  return NextResponse.json(payload, {
    status,
    headers: {
      "cache-control": "no-store, max-age=0",
      "x-content-type-options": "nosniff",
    },
  });
}

function pick(body: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = body[key];

    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  return null;
}

export async function POST(request: NextRequest) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");

  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return noStoreJson({ error: "Payload too large." }, 413);
  }

  const auth = request.headers.get("authorization");
  const headerSecret = auth?.startsWith("Bearer ")
    ? auth.slice(7)
    : request.headers.get("x-webhook-secret");

  // Authenticate before parsing the email body.
  if (!validateInboundSecret(headerSecret)) {
    return noStoreJson({ error: "Unauthorized." }, 401);
  }

  const contentType = request.headers.get("content-type") ?? "";

  const supported =
    contentType.includes("application/json") ||
    contentType.includes("application/x-www-form-urlencoded") ||
    contentType.includes("multipart/form-data");

  if (!supported) {
    return noStoreJson({ error: "Unsupported content type." }, 415);
  }

  let body: Record<string, unknown>;

  try {
    if (contentType.includes("application/json")) {
      body = (await request.json()) as Record<string, unknown>;
    } else {
      const form = await request.formData();

      // Attachments are intentionally ignored. Only text fields are retained.
      body = Object.fromEntries(
        [...form.entries()].flatMap(([key, value]) =>
          typeof value === "string" ? [[key, value]] : [],
        ),
      );
    }
  } catch {
    return noStoreJson({ error: "Invalid request body." }, 400);
  }

  const email = {
    from: pick(body, ["from", "sender", "From", "envelope_from"]),
    subject: pick(body, ["subject", "Subject"]),
    text: pick(body, [
      "text",
      "textBody",
      "plain",
      "body-plain",
      "stripped-text",
    ]),
    html: pick(body, [
      "html",
      "htmlBody",
      "body-html",
      "stripped-html",
    ]),
    message_id: pick(body, [
      "message_id",
      "messageId",
      "Message-Id",
      "Message-ID",
    ]),
  };

  if (!looksLikeLinkedInAcceptance(email)) {
    return noStoreJson(
      {
        ok: true,
        ignored: true,
        reason: "Not a LinkedIn acceptance notification.",
      },
      202,
    );
  }

  try {
    const result = await processLinkedInAcceptanceEmail(email);
    return noStoreJson(result, 200);
  } catch (error) {
    // Keep implementation/database details out of external webhook responses.
    console.error("LinkedIn acceptance processing failed", {
      error: error instanceof Error ? error.message : "unknown",
    });

    if (
      error instanceof Error &&
      error.message === "Inbound acceptance rate limit exceeded."
    ) {
      return noStoreJson({ error: "Rate limited." }, 429);
    }

    return noStoreJson({ error: "Processing failed." }, 500);
  }
}
