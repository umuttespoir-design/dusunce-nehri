# Düşünce Nehri

MÖ 700'den günümüze (2026) felsefe tarihini zaman, coğrafya ve etki zincirleri üzerinde gösteren etkileşimli atlas.

## Özellikler

- **6 coğrafi/kültürel şeritte 92 düşünür** (Antik Yunan-Roma, İslam Dünyası, Hindistan, Çin, Avrupa, Anadolu-Osmanlı-Türkiye)
- **140 etki bağı** (37 şeritler arası köprü) ve **60 tarihsel olay**
- **Yapışkan eksen & kaydırılabilir/daraltılabilir şeritler** (D3.js v7, derleme adımı yok)
- **Etkileşimli minimap** (sürükleyerek kaydırma ve kenar tutamaçlarıyla yakınlaştırma)
- **Fikir İzleri**, **Zaman İmleci** (paralel tarih görünümü), **etkileşimli okul filtreleri**
- **Gelişmiş arama** (`/` kısayolu; isim, eser ve temel fikirler içinde Türkçe uyumlu arama)
- Açık (parşömen) / Karanlık (ceviz/bakır) tema desteği ve mobil uyumlu alt çekmece paneli

## Teknoloji

- Saf HTML, CSS ve ES Module JavaScript
- [D3.js v7](https://d3js.org/) (CDN üzerinden yüklenir)
- Yapılandırma / build adımı gerektirmez

## Cloudflare Pages Ayarları

- **Production branch:** `main`
- **Framework preset:** `None`
- **Build command:** *(boş)*
- **Build output directory:** *(boş veya `.`)*

[`_headers`](_headers) güvenlik/önbellek başlıklarını ve [`.assetsignore`](.assetsignore) dosyası `scripts/`, `reports/` gibi dahili dosyaları canlı yüklemeden hariç tutma kurallarını içerir.
