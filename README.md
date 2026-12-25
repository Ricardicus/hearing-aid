# Direkttext för mobilen

[Öppna Direkttext på mobilen](https://ricardicus.github.io/hearing-aid/)

En fristående webbapp för svenska undertexter. Ljud och text behandlas i webbläsaren utan någon server för taligenkänning.

## Textvisning

När appen lyssnar kan du trycka på **Bara text** för att ge undertexterna mer plats. Tryck på **Visa kontroller** för att gå tillbaka medan textningen fortsätter.

Välj **Textvisning** ovanför **Starta**. Du kan byta läge även medan mikrofonen är på.

- **Auto · 3 sekunder** är förvalt. Den aktuella frasen försvinner tre sekunder efter den senaste textuppdateringen.
- **Rensa vid tystnad** visar alla fraser tills mikrofonen har registrerat 2, 3, 5, 10 eller 30 sekunder utan tal. Välj tid under **Efter**.
- **Senaste frasen** eller **Senaste 2–5, 10, 20 eller 50 fraserna** behåller det valda antalet även under pauser. Den pågående frasen räknas en gång, även om orden ändras.
- **Tills jag rensar** behåller alla fraser på sidan.

Den senaste frasen visas i vitt. Bläddra upp för att läsa äldre text och tillbaka till slutet för att följa samtalet igen. **Rensa** tar bort all text direkt. Om du minskar antalet fraser tas äldre text bort. Webbläsaren kommer ihåg inställningarna. Texten försvinner när sidan laddas om.

Om **Textvisning** saknas i en tidigare sparad app, öppna den med internetanslutning och ladda om sidan när uppdateringen har hämtats. Sparade modellfiler återanvänds.

## GitHub Pages

Vid push till main kör GitHub Actions `npm run build:pages` och publicerar `pages-dist/`. Bygget hämtar och verifierar Tiny, Base, Base Q4, Base Q4F16 och Small med SHA-256. Webbplatsen är cirka 974 MB. Telefonen hämtar bara den valda modellen. Medium hämtas från Hugging Face eftersom alla modellerna tillsammans överskrider gränsen på 1 GB för GitHub Pages.

ONNX-filerna för de fem modellerna ingår i publiceringen. Motorn whisper.cpp ingår också. Dess Q5-modeller hämtas separat från KBLab för att hålla publiceringen under 1 GB. För lokal kontroll av hela publiceringen behövs ungefär 1 GB ledigt utrymme. Kör `npm run build:pages` och sedan `python3 -m http.server 8790 --bind 127.0.0.1 --directory pages-dist`.

## iPhone och iPad

Prova Tiny om sidan laddas om under textning. För att minska minnesbehovet släpper appen modellen när du stoppar och sparar stora filer i delar på cirka 4 MB vid offlinelagring. Om en avbruten session upptäcks vid omladdning väljs Tiny tillfälligt. Du kan fortfarande välja en annan modell. Ladda om sidan efter en uppdatering och spara modellen offline igen.

## Testa på Mac lokalt

Dubbelklicka på Start.command och öppna http://127.0.0.1:8787/ i Chrome. Servern är bara tillgänglig på datorn. Avsluta med Ctrl+C.

Den lokala servern i `serve.py` svarar med HTTP 206 när Transformers.js begär den första byten för att kontrollera en modells filstorlek. Därefter hämtas hela filen med HTTP 200.

## Använd på telefonen

1. Kör ./setup.sh i mobile/ om modellfilerna saknas. Filerna i site/vendor och site/models ingår inte i Git. Skriptet hämtar och verifierar dem.
2. Lägg upp **innehållet i site/** på en statisk webbserver med giltig HTTPS. En underkatalog med avslutande snedstreck fungerar. Servern måste tillåta enskilda filer på 160 MB och leverera .mjs som JavaScript och .wasm som application/wasm. Använd inga omskrivningar till index.html för modellfiler.
3. Öppna HTTPS-adressen på telefonen. Lägg till på hemskärmen via delningsmenyn i Safari eller installationsmenyn i Chrome. Öppna appen från hemskärmen.
4. Välj modell. På wifi, öppna **Mikrofon, prestanda och offline** och tryck på **Spara** för den valda modellen. Vänta tills **Tillgänglig offline** visas. Testa genom att stänga och öppna appen i flygplansläge. Webbläsaren kan rensa lagrade filer om utrymmet tar slut.
5. Tryck på **Starta** och tillåt mikrofonen. Vänta tills **Lyssnar på svenska** visas. Byt mikrofon när appen är stoppad. Justera förstärkningen med reglaget. Håll appen synlig. Mikrofonen stängs av när sidan döljs.

## Modellval

Tiny är förvald på iPhone och iPad. Base är förvald på övriga enheter. Tryck på **Stoppa** för att byta modell. Webbläsaren kommer ihåg ditt val. Modellen hämtas först när du startar eller väljer att spara den offline.

| KB-Whisper med ONNX | Modellfiler | Första hämtning inklusive programmet |
|---|---:|---:|
| Tiny | 124 MB | 151 MB |
| Base | 186 MB | 214 MB |
| Base Q4 | 146 MB | 174 MB |
| Base Q4F16 | 87 MB | 114 MB |
| Small | 411 MB | 438 MB |
| Medium | 990 MB | 1 017 MB |

Vid lokal körning levereras Base med webbplatsen. Övriga modeller hämtas från Kungliga bibliotekets konto KBLab på Hugging Face. Hugging Face får vanliga nedladdningsförfrågningar. Allt ljud och all text bearbetas lokalt. Medium kan kräva mer minne än vad en mobil webbläsare har tillgång till.

Vid start visar stapeln hur mycket av den valda modellen som lästs in. Därefter startar talmotorn. När du sparar offline visas förloppet för varje fil. Spara varje modell du vill kunna köra utan nätverk.

## Talmotor

Stoppa textningen och öppna **Mikrofon, prestanda och offline → Talmotor**. Under textning ser du den aktiva motorn bredvid mikrofonstatusen.

- **Auto** jämför WebGPU och CPU när webbläsaren erbjuder WebGPU. En motor i taget kör ett syntetiskt testljud. Efter uppvärmning används medeltiden för två körningar per motor. Appen väljer den snabbaste och sparar resultatet för modellen, webbläsaren och antalet CPU-trådar. Tryck på **Testa igen vid nästa start** för att göra om mätningen.
- **whisper.cpp · Q5 · CPU** använder en CPU-tråd och WebAssembly SIMD. Auto jämför bara ONNX-lägena.
- **whisper.cpp · Q5 · WebGPU (test)** kör delar av beräkningen på grafikkretsen. Det kräver WebGPU med `shader-f16` i en web worker. Vid fel eller om stöd saknas tar whisper.cpp på CPU över med samma Q5-modell. Det kan ta en stund att starta om textningen.
- **WebGPU** är experimentellt. Vid fel eller om stöd saknas går appen över till CPU. Övergången kan pausa textningen medan modellen laddas om.
- **CPU** hoppar över GPU-testet. Prova detta läge med Tiny om telefonen blir varm eller sidan laddas om.

Första jämförelsen kan ta tid och modellen kan behöva hämtas flera gånger. Spara gärna modellen offline på wifi först. Vänta tills **Lyssnar på svenska** visas innan du börjar prata. Mätningen avser beräkningstid för testljudet. Den säger inget om textens riktighet eller hela fördröjningen.

### Prova whisper.cpp på mobilen

1. Stoppa textningen och välj **Tiny** under **Modell**.
2. Öppna **Mikrofon, prestanda och offline → Talmotor** och välj **whisper.cpp · Q5 · WebGPU (test)** eller **whisper.cpp · Q5 · CPU**. Appen kommer ihåg valet.
3. Tryck på **Spara Tiny Q5 offline** på wifi. Vänta på **Tillgänglig offline**. När du sparar WebGPU-läget ingår även CPU-motorn. Har du redan sparat Q5 för CPU, tryck på sparknappen igen efter bytet för att lägga till WebGPU.
4. Tryck på **Starta**. Bredvid statusen visas **whisper.cpp · WebGPU** eller **whisper.cpp · CPU**. Tiden för senaste textningen visas i inställningarna. Den första textningen kan ta längre tid när grafikkretsen förbereds. Du kan byta tillbaka till **Auto** efter **Stoppa**.

Tiny kräver cirka 31 MB för CPU eller 35 MB för WebGPU inklusive reservmotorn. Grafikkretsen behöver också arbetsminne. Om sidan laddas om under textning på iPhone väljer appen Tiny på CPU vid nästa besök i samma flik. Q5-modellfilerna är cirka 30 MB för Tiny, 55 MB för Base, 175 MB för Small och 539 MB för Medium. De två största är främst avsedda för datorer. Base Q4 och Q4F16 är ONNX-varianter. Om någon av dem är vald vid bytet används Base Q5.

Ljudet stannar i webbläsaren. Motorn läser modellfilen direkt till WebAssembly-minnet, kontrollerar SHA-256 och släpper arbetsminnet när du stoppar. Hastigheten och minnesbehovet varierar mellan enheter. Prova Tiny om större modeller inte fungerar.

### Bygg om whisper.cpp vid behov

De färdigbyggda filerna i `site/cpp/` ingår i webbappen och kopieras av båda byggkommandona. Källkoden till kopplingen finns i `cpp/caption.cpp`. Med Emscripten 4.0.15 aktiverat, CMake, Git och Python 3 kan du köra `python3 cpp/build.py` från `mobile/`. Skriptet hämtar [whisper.cpp v1.7.6](https://github.com/ggml-org/whisper.cpp/tree/v1.7.6) och bygger den låsta revisionen. Med en lokal klon kan du köra `python3 cpp/build.py ../.whisper`. MIT-licensen följer med i `site/cpp/LICENSE.txt`.

För WebGPU, aktivera Emscripten 7.0.5 och kör `python3 cpp/build.py --webgpu`. Den separata motorn använder [whisper.cpp c331e9c](https://github.com/ggml-org/whisper.cpp/tree/c331e9ca30b539cb5104150cabd654b6d6cd011c) med ggml WebGPU, Emdawnwebgpu och Asyncify. Licenser finns i `site/cpp/WEBGPU-LICENSE.txt`.

WebGPU-motorn väljer Flash Attention när grafikkretsen stöder `subgroups`. Utan det stödet används vanlig attention för att undvika att data flyttas fram och tillbaka mellan CPU och GPU i varje lager. Motorn reserverar från början plats för 16 samtidiga token i avkodaren. Utrymmet kan växa vid behov. Gränsen för hur mycket ljud som tolkas åt gången är oförändrad.

## Snabbare textning

Välj Tiny för lägre fördröjning. Base Q4F16 är ett alternativ att prova på mobilen. Det hade lägre minnesförbrukning än Base Q8 i Chrome på Mac med iPhone-inställningarna. Base Q4 gav ingen tydlig minnesvinst. Safari kan ge andra resultat. De första orden visas medan modellen arbetar och kan korrigeras i nästa uppdatering.

Öppna sidan igen efter första besöket. Appens service worker aktiverar då isolering så att ONNX kan använda upp till fyra trådar. Webbläsare utan stöd använder en tråd. För att få flertrådskörning redan vid första besöket kan värden skicka HTTP-rubrikerna `Cross-Origin-Opener-Policy: same-origin` och `Cross-Origin-Embedder-Policy: require-corp` för sidan och arbetsskripten.

Under **Mikrofon, prestanda och offline → CPU-trådar** kan du välja Automatiskt, 1, 2 eller 4 när mikrofonen är av. Automatiskt väljer upp till två trådar för Tiny på iPhone och iPad och en för övriga modeller på dessa enheter. På andra enheter används upp till fyra trådar. Webbläsarens stöd och antalet tillgängliga processorkärnor begränsar valet.

Tiden i millisekunder visar hur lång tid modellen behövde för den senaste ljudbiten. Den inkluderar inte väntan på mikrofonljud. Om telefonen blir varm eller instabil, välj 1. Om flertrådad start misslyckas försöker appen igen med en tråd.

## Teknik och begränsningar

[KB-Whisper Base](https://huggingface.co/KBLab/kb-whisper-base) från Kungliga biblioteket, kvantiserad ONNX, körs med Transformers.js 4.3.2 och ONNX Runtime Web i en web worker med WebAssembly SIMD eller WebGPU. Arbetsminnesbehovet är större. Ljudet samplas om till 16 kHz och en enkel nivådetektor delar upp talet vid pauser eller efter 7,5 sekunder. Buller kan utlösa felaktiga undertexter. På långsamma enheter kan texten släpa efter och fraser hoppas över. Storlek och förstärkning sparas lokalt.

Vid ny publicering, byt cacheversion i både site/app.js och site/sw.js. Spara sedan offline igen.

## Automatiskt test på Mac

Starta webbservern ovan. Kör följande från mobile/ med Node.js, Chrome, ffmpeg och den svenska rösten Alva installerade.

```sh
say -v Alva -o /tmp/hearing-swedish.aiff 'Hej och välkommen. I dag ska vi prata om hur vädret blir i Stockholm.'
ffmpeg -i /tmp/hearing-swedish.aiff -af apad=pad_dur=2 -ar 48000 /tmp/hearing-sv.wav
node tests/browser.cjs
```

Testet kör Chrome med en tillfällig profil, sparar appen offline, simulerar nätavbrott och matar in syntetiskt tal. Det söker efter Stockholm i undertexten. Kör ONLINE=1 node tests/browser.cjs för att hoppa över offlinesteget.

Kör `ONLINE=1 REVISIT=1 ENGINE=wasm RETENTION=1 node tests/browser.cjs` för att testa textvisning med upprepade fraser, ändrad gräns, tystnad, manuell rensning och sparade inställningar.

Testa Tiny med `ONLINE=1 REVISIT=1 MODEL=tiny node tests/browser.cjs`. Testa Small eller Medium med `ONLINE=1 MODEL=small node tests/browser.cjs` respektive `ONLINE=1 MODEL=medium node tests/browser.cjs`. Lägg till `PROBE=1` för att avbryta efter första procenten.

## DigitalOcean App Platform

Använd Git-repot som innehåller package.json. I App Platform väljer du **Static Site** med följande inställningar.

| Fält | Värde |
|---|---|
| Source Directory | / (roten av detta repo) |
| Build Command | npm run build |
| Output Directory | dist |
| Index Document | index.html |

Node.js behövs bara vid bygget. Bygget hämtar och kontrollerar bibliotekens kontrollsummor om de saknas och skapar en statisk webbplats på cirka 28 MB. I dist hämtas även Base direkt från KBLab på Hugging Face när användaren väljer Starta eller sparar offline. Publicera enbart dist. Öppna HTTPS-adressen på telefonen. Ingen separat backend, API-nyckel eller GPU behövs.

För att testa bygget lokalt, kör `npm run build` och `python3 -m http.server 8788 --bind 127.0.0.1 --directory dist`. Öppna http://127.0.0.1:8788/ eller kör `PORT=8788 node tests/browser.cjs` i ett annat terminalfönster.


### Jämför modeller i Chrome på Mac

Kör `MEMORY=1 IOS=1 ONLINE=1 MODEL=baseq4f16 node tests/browser.cjs` efter att du skapat ljudklippet. Upprepa med tiny, base eller baseq4. IOS aktiverar webbappens iPhone-inställningar i Chrome. Minnesmätningen avser den största observerade RSS-nivån för en renderingsprocess, samplad var 200 ms. Tiderna mäts från uppspelning efter att modellen laddats. Testet mäter inte Safari på en fysisk iPhone.


För att jämföra trådar med samma inspelning, kör `IOS=1 MEMORY=1 ONLINE=1 REVISIT=1 MODEL=tiny THREADS=2 node tests/browser.cjs`. Byt 2 mot 1, 4 eller 0 för automatiskt val. Raden BENCH anger tid till första text, tider för enskilda transkriberingar i millisekunder och inställt antal trådar.


### Kontrollera talmotorerna

Kör följande i Chrome på en Mac med WebGPU och testklippet ovan. Varje test får en egen tillfällig profil.

```sh
IOS=1 MODEL=tiny ENGINE=auto CHECK_AUTO=1 node tests/browser.cjs
IOS=1 MODEL=tiny ENGINE=cpp EXPECT_FINAL=cpp MEMORY=1 node tests/browser.cjs
IOS=1 MODEL=tiny ENGINE=cpp RETENTION=1 node tests/browser.cjs
IOS=1 MODEL=tiny ENGINE=cpp-gpu EXPECT_ENGINE=cpp-gpu EXPECT_FINAL=cpp-gpu node tests/browser.cjs
IOS=1 MODEL=tiny ENGINE=cpp-gpu EXPECT_ENGINE=cpp-gpu FAIL_GPU=1 EXPECT_FINAL=cpp node tests/browser.cjs
IOS=1 MODEL=tiny ENGINE=cpp-gpu NO_GPU=1 EXPECT_ENGINE=cpp EXPECT_FINAL=cpp node tests/browser.cjs
IOS=1 ENGINE=webgpu EXPECT_FINAL=webgpu node tests/browser.cjs
ONLINE=1 REVISIT=1 ENGINE=webgpu EXPECT_ENGINE=webgpu FAIL_GPU=1 EXPECT_FINAL=wasm node tests/browser.cjs
```

På Mac kan du även köra samma testklipp i WebKit med servern igång. Testet använder Tiny Q5 i en separat web worker utan att öppna mikrofonen. Det kräver att den valda motorn fungerar, kontrollerar att ordet Stockholm finns med och skriver ut tiden i millisekunder för tre körningar. Första körningen inkluderar uppvärmning. Testet mäter bara själva beräkningen på din Mac.

```sh
swift tests/webkit.swift
ENGINE=cpp swift tests/webkit.swift
```
