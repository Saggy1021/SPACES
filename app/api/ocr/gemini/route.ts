import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MODELS = ['gemini-2.5-flash', 'gemini-2.0-flash'];

const PROMPT = `You are an expert receipt and Indian payment screenshot parser (Google Pay / GPay, PhonePe, Paytm, BHIM, CRED, Amazon Pay, bank transfer screenshots, and paper receipts).

Carefully read ALL visible text in this image and extract the single expense as JSON with these exact keys (use null only if truly absent):
{
  "title": "short meaningful expense title (2-5 words, e.g. 'Zomato Order', 'Paid to Rahul', 'Electricity Bill')",
  "merchant": "exact payee, recipient, or store name",
  "amount": 123.45,
  "currency": "INR",
  "spentOn": "YYYY-MM-DD",
  "category": "one of: General, Food & Dining, Groceries, Shopping, Fuel, Utilities, Travel, Health, Entertainment, Other",
  "paymentMethod": "e.g. GPay UPI, PhonePe UPI, Paytm UPI, BHIM UPI, Card, Net Banking, Cash",
  "txReference": "12-digit UTR, UPI transaction ID, Google transaction ID, or receipt/invoice number",
  "notes": "concise summary of extra important details: payment time, recipient UPI ID, bank name, payment status (e.g. Completed/Paid), or itemized summary"
}

Rules:
- For GPay/PhonePe/Paytm screenshots, the large bold number (often next to ₹ or Rs) is the amount. NEVER confuse UTR numbers, phone numbers, dates, or account balances with the amount.
- Convert dates like "23 Dec 2026" or "Dec 23, 2026" into YYYY-MM-DD.
- Infer the category smartly from the merchant/payee name when clear (e.g. Swiggy/Zomato/cafe -> Food & Dining, Blinkit/Zepto/DMart -> Groceries, Uber/Ola/IRCTC -> Travel, HP/IOCL/BPCL -> Fuel, Jio/Airtel/EB -> Utilities, Apollo/1mg -> Health).
- Return ONLY valid JSON.`;

export async function POST(request: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('[ocr-gemini] GEMINI_API_KEY not configured');
    return NextResponse.json({ ok: false, fallback: true, error: 'Gemini not configured' }, { status: 503 });
  }

  const client = await createClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const form = await request.formData();
    const file = form.get('image');
    if (!(file instanceof File)) {
      return NextResponse.json({ ok: false, error: 'Missing image' }, { status: 400 });
    }
    if (!ALLOWED_MIME.has(file.type) || file.size > MAX_BYTES) {
      return NextResponse.json({ ok: false, fallback: true, error: 'Unsupported image' }, { status: 400 });
    }

    const bytes = Buffer.from(await file.arrayBuffer());
    const base64 = bytes.toString('base64');

    let raw = '';
    let usedModel = '';

    for (const model of MODELS) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [
              {
                parts: [
                  { text: PROMPT },
                  { inline_data: { mime_type: file.type, data: base64 } },
                ],
              },
            ],
            generationConfig: {
              response_mime_type: 'application/json',
              temperature: 0.1,
            },
          }),
        }
      );

      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
        usedModel = model;
        if (raw) break;
      } else {
        const errBody = await res.text().catch(() => '');
        console.error('[ocr-gemini] model failed', model, res.status, errBody.slice(0, 200));
      }
    }

    if (!raw) {
      return NextResponse.json({ ok: false, fallback: true, error: 'AI scan unavailable' }, { status: 502 });
    }

    // Strip markdown code fences if present
    const cleaned = raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
    const parsed = JSON.parse(cleaned) as {
      title?: string | null;
      merchant?: string | null;
      amount?: number | string | null;
      currency?: string | null;
      spentOn?: string | null;
      category?: string | null;
      paymentMethod?: string | null;
      txReference?: string | null;
      notes?: string | null;
    };

    const amt = typeof parsed.amount === 'number'
      ? parsed.amount
      : Number.parseFloat(String(parsed.amount ?? '').replace(/[₹,\s]/g, ''));
    const validAmount = Number.isFinite(amt) && amt > 0 ? amt : null;

    return NextResponse.json({
      ok: true,
      provider: usedModel,
      data: {
        title: parsed.title?.trim() || '',
        merchant: parsed.merchant?.trim() || '',
        amountDisplay: validAmount !== null ? validAmount.toFixed(2) : '',
        amountMinor: validAmount !== null ? Math.round(validAmount * 100) : null,
        currency: parsed.currency?.trim().toUpperCase() || 'INR',
        spentOn: parsed.spentOn && /^\d{4}-\d{2}-\d{2}$/.test(parsed.spentOn) ? parsed.spentOn : '',
        category: parsed.category?.trim() || 'General',
        paymentMethod: parsed.paymentMethod?.trim() || '',
        txReference: parsed.txReference?.trim() || '',
        notes: parsed.notes?.trim() || '',
      },
    });
  } catch (err) {
    console.error('[ocr-gemini] parse error', err instanceof Error ? err.message : String(err));
    return NextResponse.json({ ok: false, fallback: true, error: 'Could not parse receipt' }, { status: 500 });
  }
}
