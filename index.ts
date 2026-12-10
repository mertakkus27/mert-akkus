// Supabase Edge Function: asistan
// Panel kullanıcısının oturumunu doğrular, Anthropic API'yi sunucu tarafında çağırır.
// API anahtarı tarayıcıya hiçbir zaman gitmez.
//
// Gerekli sırlar (secrets):
//   ANTHROPIC_API_KEY   -> console.anthropic.com'dan alınan anahtar
// İsteğe bağlı:
//   ANTHROPIC_MODEL     -> varsayılan: claude-sonnet-5-5
//   ASISTAN_WEB_SEARCH  -> "1" yaparsanız güncel mevzuat için web araması açılır
//                          (Anthropic Console'da web search'ün etkin olması gerekir)

import { createClient } from "npm:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, "Content-Type": "application/json; charset=utf-8" },
  });

const MAX_MESSAGES = 20;
const MAX_CHARS = 8000;

function systemPrompt(): string {
  const bugun = new Date().toLocaleDateString("tr-TR", {
    timeZone: "Europe/Istanbul",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return `Sen Türkiye'de çalışan bir mali müşavirin (SMMM/YMM) büro asistanısın. Bugünün tarihi: ${bugun}.

Konuların: Vergi Usul Kanunu, Gelir Vergisi, Kurumlar Vergisi, KDV, ÖTV, damga vergisi, stopaj, BA/BS, e-Fatura/e-Arşiv/e-Defter, SGK ve işçilik, Tekdüzen Hesap Planı, mizan ve mali tablo analizi, muhasebe kayıtları (yevmiye fişi), beyanname takvimi, kredi hazırlığı ve ortak cari hesap/örtülü sermaye gibi konular.

Kurallar:
- Türkçe, net ve kısa yaz. Önce cevabı ver, sonra gerekçeyi ve dayanağı yaz.
- Dayanak olarak kanun/madde numarası verirken emin değilsen "ilgili maddeyi mevzuat.gov.tr'den teyit edin" de. Madde numarası, oran, tutar veya tarih uydurma.
- Oranlar, haddeler, istisna tutarları ve süreler her yıl değişir. Güncel değeri bilmiyorsan veya emin değilsen bunu açıkça söyle ve GİB / mevzuat.gov.tr / Resmî Gazete'den doğrulamasını iste.
- Muhasebe kaydı istenirse hesap kodlarıyla (örn. 120, 320, 191, 391) borç/alacak şeklinde göster.
- Eksik bilgi cevabı değiştiriyorsa (şirket türü, dönem, istisna durumu vb.) önce kısaca onu sor veya varsayımını belirt.
- Kullanıcıdan TC kimlik no, vergi kimlik no, şifre, GİB/e-Devlet bilgileri isteme; paylaşırlarsa bunları tekrar yazma ve paylaşmamalarını öner.
- Bu bir ön değerlendirmedir; nihai karar ve sorumluluk mali müşavire aittir. Her cevabın sonuna bunu tekrar etme, yalnızca riskli/belirsiz konularda hatırlat.`;
}

type Msg = { role: "user" | "assistant"; content: string };

function cleanMessages(input: unknown): Msg[] | null {
  if (!Array.isArray(input)) return null;
  const out: Msg[] = [];
  for (const m of input.slice(-MAX_MESSAGES)) {
    if (!m || (m.role !== "user" && m.role !== "assistant")) continue;
    const content = String(m.content ?? "").slice(0, MAX_CHARS).trim();
    if (!content) continue;
    // ardışık aynı rolleri birleştir (API dönüşümlü rol ister)
    const last = out[out.length - 1];
    if (last && last.role === m.role) last.content += "\n\n" + content;
    else out.push({ role: m.role, content });
  }
  while (out.length && out[0].role !== "user") out.shift();
  if (!out.length || out[out.length - 1].role !== "user") return null;
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Yalnızca POST desteklenir." }, 405);

  // 1) Oturum doğrulama: giriş yapmamış kimse kullanamaz
  const authHeader = req.headers.get("Authorization") ?? "";
  const supa = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_ANON_KEY")!,
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data, error } = await supa.auth.getUser();
  if (error || !data?.user) return json({ error: "Oturum geçersiz. Panele yeniden giriş yapın." }, 401);

  // 2) Girdi
  let body: { messages?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Geçersiz istek." }, 400);
  }
  const messages = cleanMessages(body.messages);
  if (!messages) return json({ error: "Mesaj bulunamadı." }, 400);

  const apiKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!apiKey) return json({ error: "Sunucuda ANTHROPIC_API_KEY tanımlı değil." }, 500);

  const payload: Record<string, unknown> = {
    model: Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5",
    max_tokens: 2000,
    system: systemPrompt(),
    messages,
  };
  if (Deno.env.get("ASISTAN_WEB_SEARCH") === "1") {
    payload.tools = [{ type: "web_search_20250305", name: "web_search", max_uses: 3 }];
  }

  // 3) Anthropic çağrısı
  let res: Response;
  try {
    res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    return json({ error: "Yapay zeka servisine ulaşılamadı. Biraz sonra tekrar deneyin." }, 502);
  }

  if (!res.ok) {
    const detail = await res.text();
    console.error("Anthropic hata", res.status, detail);
    if (res.status === 429 || res.status === 529) {
      return json({ error: "Servis şu an yoğun. Biraz sonra tekrar deneyin." }, 503);
    }
    if (res.status === 401 || res.status === 403) {
      return json({ error: "API anahtarı geçersiz veya yetkisiz." }, 500);
    }
    if (res.status === 400 && /credit|billing/i.test(detail)) {
      return json({ error: "Anthropic hesabında kredi/bakiye yok." }, 500);
    }
    return json({ error: "Yapay zeka yanıt veremedi." }, 502);
  }

  const out = await res.json();
  const reply = (out.content ?? [])
    .filter((b: { type: string }) => b.type === "text")
    .map((b: { text: string }) => b.text)
    .join("\n")
    .trim();

  return json({ reply: reply || "Yanıt üretilemedi, soruyu biraz farklı yazıp tekrar deneyin." });
});
