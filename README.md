# Direkttext för mobilen

En fristående webbapp för svenska undertexter. Ljud och text behandlas i webbläsaren utan någon server för taligenkänning. Bara den aktuella frasen visas. Den försvinner tre sekunder efter senaste uppdateringen.

## Testa på Mac lokalt

Dubbelklicka på Start.command och öppna http://127.0.0.1:8787/ i Chrome. Servern är bara tillgänglig på datorn. Avsluta med Ctrl+C.

## Använd på telefonen

1. Kör ./setup.sh i mobile/ om modellfilerna saknas. Filerna i site/vendor och site/models ingår inte i Git. Skriptet hämtar och verifierar dem.
2. Lägg upp **innehållet i site/** på en statisk webbserver med giltig HTTPS. En underkatalog med avslutande snedstreck fungerar. Servern måste tillåta enskilda filer på 160 MB och leverera .mjs som JavaScript och .wasm som application/wasm. Använd inga omskrivningar till index.html för modellfiler.
3. Öppna HTTPS-adressen på telefonen. Lägg till på hemskärmen via delningsmenyn i Safari eller installationsmenyn i Chrome. Öppna appen från hemskärmen.
4. På wifi, välj **Mikrofon och offline → Spara offline**. Vänta tills **Tillgänglig offline** visas. Testa genom att stänga och öppna appen i flygplansläge. Webbläsaren kan rensa lagrade filer om utrymmet tar slut.
5. Tryck på **Starta** och tillåt mikrofonen. Vänta tills **Lyssnar på svenska** visas. Byt mikrofon när appen är stoppad. Justera förstärkningen med reglaget. Håll appen synlig. Mikrofonen stängs av när sidan döljs.

## Teknik och begränsningar

[KB-Whisper Base](https://huggingface.co/KBLab/kb-whisper-base) från Kungliga biblioteket, kvantiserad ONNX, körs med Transformers.js 3.7.2 och ONNX Runtime Web i en web worker med WebAssembly SIMD. Första hämtningen är cirka 210 MB. Arbetsminnesbehovet är större. Ljudet samplas om till 16 kHz och en enkel nivådetektor delar upp talet vid pauser eller efter 7,5 sekunder. Buller kan utlösa felaktiga undertexter. På långsamma enheter kan texten släpa efter och fraser hoppas över. Storlek och förstärkning sparas lokalt.

Vid ny publicering, byt cacheversion i både site/app.js och site/sw.js. Spara sedan offline igen.

## Automatiskt test på Mac

Starta webbservern ovan. Kör följande från mobile/ med Node.js, Chrome, ffmpeg och den svenska rösten Alva installerade.

```sh
say -v Alva -o /tmp/hearing-swedish.aiff 'Hej och välkommen. I dag ska vi prata om hur vädret blir i Stockholm.'
ffmpeg -i /tmp/hearing-swedish.aiff -af apad=pad_dur=2 -ar 48000 /tmp/hearing-sv.wav
node tests/browser.cjs
```

Testet kör Chrome med en tillfällig profil, sparar appen offline, simulerar nätavbrott och matar in syntetiskt tal. Det söker efter Stockholm i undertexten. Kör ONLINE=1 node tests/browser.cjs för att hoppa över offlinesteget.
