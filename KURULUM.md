# Asistan kurulumu

## 1) Dosyaları yerleştirin
Sitenizin ana klasöründe (index.html'in olduğu yerde):

| Dosya | Ne yapılacak |
|---|---|
| `index.html` | Eskisinin yerine koyun (JS adı v31 oldu) |
| `index-BZc1oxqy-v31.js` | Yeni dosyayı ekleyin (v30'u silebilirsiniz) |
| `index-YeTsUO55.css` | Mizan düzeltmesi, eskisinin yerine |
| `asistan/index.html` | `asistan` klasörü açıp içine koyun (`finans/` klasörü gibi) |

Eski `asistan.html` (claude.ai'ye yönlendiren sayfa) artık gerekmiyor.

## 2) Claude API anahtarı
claude.ai aboneliği API'yi kapsamaz; ayrı hesap gerekir:
1. console.anthropic.com → hesap açın, kredi yükleyin
2. API Keys → yeni anahtar oluşturun
3. Billing/Limits kısmından aylık harcama limiti koyun (maliyet kontrolü)

## 3) Supabase'e fonksiyonu yükleyin
Bilgisayarınızda Supabase CLI kuruluyken (proje: qjzbbjdpfddbikguuerq):

```
supabase login
supabase link --project-ref qjzbbjdpfddbikguuerq
supabase secrets set ANTHROPIC_API_KEY=sk-ant-...
supabase functions deploy asistan --no-verify-jwt
```

`--no-verify-jwt` güvenlik açığı değildir: fonksiyon kendi içinde
kullanıcının oturumunu doğrular (giriş yapmayan kullanıcı 401 alır).

İsteğe bağlı sırlar:
- `supabase secrets set ASISTAN_WEB_SEARCH=1` → güncel mevzuat için web araması
- `supabase secrets set ANTHROPIC_MODEL=...` → modeli değiştirmek için

## 4) Test
Panele giriş yapın → menüde "Asistan" → bir soru sorun.
Hata olursa Supabase → Edge Functions → asistan → Logs bölümüne bakın.
