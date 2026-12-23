import { NextResponse, type NextRequest } from 'next/server';
import { createClient } from '@/lib/supabase/server';

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

const PROMPT = `You are a receipt and Indian UPI payment screenshot parser (GPay, PhonePe, Paytm, BHIM, bank alerts, paper receipts).
Extract the single expense details from this image and return ONLY valid JSON with these exact keys (use null if not visible):
{
  "title": "short expense title, 2-5 words",
  "merchant": "payee or shop name",
  "amount": 123.45,
  "currency": "INR",
  "spentOn": "YYYY-MM-DD",
  "category": "one of: General, Food & Dining, Groceries, Shopping, Fuel, Utilities, Travel, Health, Entertainment, Other",
  "paymentMethod": "e.g. UPI, GPay, PhonePe, Paytm, Card, Cash",
  "txReference": "UTR or transaction ID if visible",
  "notes": "brief extra context if useful"
}`;

export async function POST(request: NextRequest) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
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

    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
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

    if (!res.ok) {
      return NextResponse.json({ ok: false, fallback: true, error: 'AI scan unavailable' }, { status: 502 });
    }

    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const raw = json.candidates?.[0]?.content?.parts?.[0]?.text ?? '';
    const parsed = JSON.parse(raw) as {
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
      : Number.parseFloat(String(parsed.amount ?? '').replace(/,/g, ''));
    const validAmount = Number.isFinite(amt) && amt > 0 ? amt : null;

    return NextResponse.json({
      ok: true,
      provider: 'gemini',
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
  } catch {
    return NextResponse.json({ ok: false, fallback: true, error: 'Could not parse receipt' }, { status: 500 });
  }
}
