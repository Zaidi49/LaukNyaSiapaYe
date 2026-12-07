interface ParsedReceipt {
  restaurantName: string;
  items: { name: string; qty: number; totalPriceSen: number; isShared: boolean }[];
  serviceChargeBps: number;
  sstBps: number;
  roundingSen?: number;
  /** Model set this when the photo is not a receipt at all (selfie, etc). */
  notAReceipt: boolean;
}

const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

// Vision models sometimes wrap JSON in ``` fences despite instructions.
function stripJsonFences(text: string): string {
  return text
    .replace(/^[\s\S]*?```(?:json)?\s*/i, (m) => (m.includes("```") ? "" : m))
    .replace(/```\s*$/, "")
    .trim();
}

function sanitizeParsed(raw: unknown): ParsedReceipt {
  const obj = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
  const items = Array.isArray(obj.items)
    ? (obj.items as Record<string, unknown>[])
        .map((it) => ({
          name: typeof it.name === "string" ? it.name.trim() : "",
          qty: typeof it.qty === "number" && Number.isFinite(it.qty) ? Math.max(1, Math.round(it.qty)) : 1,
          totalPriceSen:
            typeof it.totalPriceSen === "number" && Number.isFinite(it.totalPriceSen)
              ? Math.max(0, Math.round(it.totalPriceSen))
              : NaN,
          isShared: it.isShared === true,
        }))
        .filter((it) => it.name && Number.isFinite(it.totalPriceSen))
    : [];
  const clampBps = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? Math.min(10000, Math.max(0, Math.round(v))) : 0;
  // "Rounding 0.01" -> 1, "-0.02" -> -2; clamped to BNM magnitude.
  const clampRounding = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v)
      ? Math.min(5, Math.max(-5, Math.round(v)))
      : 0;
  return {
    restaurantName: typeof obj.restaurantName === "string" ? obj.restaurantName.trim() : "",
    items,
    serviceChargeBps: clampBps(obj.serviceChargeBps),
    sstBps: clampBps(obj.sstBps),
    roundingSen: clampRounding(obj.roundingSen),
    // Trust the model's own "this is not a receipt" judgement; a photo of a
    // face/food/room is not a readable receipt no matter what it inferred.
    notAReceipt: obj.notAReceipt === true || items.length === 0,
  };
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    imageDataUrl?: unknown;
    lang?: unknown;
  } | null;
  const lang = body?.lang === "bm" ? "bm" : "en";

  const apiKey = process.env.ILMU_API_KEY;
  if (!apiKey) {
    return Response.json(
      {
        error:
          lang === "bm"
            ? "ILMU_API_KEY belum diset dalam .env.local — sila isi manual dulu."
            : "ILMU_API_KEY is not set in .env.local — please enter manually for now.",
      },
      { status: 503 },
    );
  }
  const baseUrl = process.env.ILMU_API_BASE_URL || "https://api.ilmu.ai/v1";
  const model = process.env.ILMU_VISION_MODEL || "ilmu-vision-v1.3";

  const imageDataUrl = typeof body?.imageDataUrl === "string" ? body.imageDataUrl : "";
  if (!imageDataUrl.startsWith("data:image/")) {
    return Response.json(
      { error: lang === "bm" ? "Gambar resit tak sah" : "Invalid receipt image" },
      { status: 400 },
    );
  }
  if (imageDataUrl.length > MAX_IMAGE_BYTES * 1.37) {
    return Response.json(
      {
        error:
          lang === "bm"
            ? "Gambar resit terlalu besar (> 3MB)"
            : "Receipt image is too large (> 3MB)",
      },
      { status: 400 },
    );
  }

  const prompt = `You read Malaysian restaurant receipts. Reply with STRICT raw JSON only — no markdown fences, no explanation, no commentary. Schema:
{ "restaurantName": string, "items": [{ "name": string, "qty": number, "totalPriceSen": number, "isShared": boolean }], "serviceChargeBps": number, "sstBps": number, "roundingSen": number, "notAReceipt": boolean }
Rules:
- FIRST, judge what the image is. If it is NOT a readable restaurant/food receipt (e.g. a selfie/face photo, a plate of food, a room, a screenshot of something else, a random object, or text that is too blurry to read), reply exactly { "notAReceipt": true, "restaurantName": "", "items": [], "serviceChargeBps": 0, "sstBps": 0, "roundingSen": 0 } and NOTHING else. NEVER invent items or prices for non-receipt images.
- totalPriceSen is the item line total in integer sen: RM 12.50 -> 1250.
- Extract quantities from labels like "3x Teh Tarik" -> qty: 3 (default 1).
- EXCLUDE these rows from items[]: Subtotal, Grand Total, Rounding, Cash, Change, Service Charge, SST/Tax, and any total lines.
- Map 10% Service Charge -> serviceChargeBps: 1000 (else 0). Map 6% SST -> sstBps: 600, 8% -> 800 (else 0).
- Map a "Rounding" cash-adjustment line to roundingSen in integer sen: "Rounding 0.01" -> 1, "-0.02" -> -2 (else 0). Ignore it in items[].
- isShared: false for all items (users toggle kongsi themselves).`;

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: imageDataUrl } },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      console.error(`ILMU Vision API ${res.status}: ${detail.slice(0, 300)}`);
      return Response.json(
        {
          error:
            lang === "bm"
              ? "ILMU Vision tak boleh baca resit ni — isi manual dulu ya."
              : "ILMU Vision couldn't read this receipt — enter manually for now.",
        },
        { status: 502 },
      );
    }

    const completion = (await res.json()) as {
      choices?: { message?: { content?: unknown } }[];
    };
    const content = completion.choices?.[0]?.message?.content;
    const rawText =
      typeof content === "string"
        ? content
        : Array.isArray(content)
          ? content.map((p) => (typeof p === "object" && p !== null && "text" in p ? String((p as { text: unknown }).text) : "")).join("")
          : "";
    if (!rawText) {
      return Response.json(
        {
          error:
            lang === "bm"
              ? "Resit tak dapat dibaca — isi manual dulu ya."
              : "Couldn't read receipt — enter manually for now.",
        },
        { status: 502 },
      );
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(stripJsonFences(rawText));
    } catch {
      // Model wrapped the JSON in prose — grab the outermost {...} block.
      const start = rawText.indexOf("{");
      const end = rawText.lastIndexOf("}");
      if (start === -1 || end <= start) {
        return Response.json(
          {
            error:
              lang === "bm"
                ? "Resit tak dapat dibaca — isi manual dulu ya."
                : "Couldn't read receipt — enter manually for now.",
          },
          { status: 502 },
        );
      }
      try {
        parsed = JSON.parse(rawText.slice(start, end + 1));
      } catch {
        return Response.json(
          {
            error:
              lang === "bm"
                ? "Resit tak dapat dibaca — isi manual dulu ya."
                : "Couldn't read receipt — enter manually for now.",
          },
          { status: 502 },
        );
      }
    }

    const sanitized = sanitizeParsed(parsed);

    if (sanitized.notAReceipt) {
      // Model judged the image as not a receipt (selfie, food photo, etc.)
      // or produced no usable items — reject instead of returning garbage.
      return Response.json(
        {
          error:
            lang === "bm"
              ? "Gambar ni bukan resit yang boleh dibaca (cth. selfie/gambar lain). Snap gambar resit, atau isi manual."
              : "This photo isn't a readable receipt (e.g. selfie or other image). Snap a receipt photo, or enter manually.",
        },
        { status: 422 },
      );
    }

    return Response.json(sanitized);
  } catch (e) {
    console.error(e);
    return Response.json(
      {
        error:
          lang === "bm"
            ? "Ada masalah server, cuba lagi"
            : "Server error, please try again",
      },
      { status: 500 },
    );
  }
}
