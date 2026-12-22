# TurantPhoto — Photo Enhancement Architecture (Claude Build Spec)
**For:** Dev Shakya → Claude | **Date:** 21 Dec 2026 | **Companion:** `architecture-plan.md`
**Problem:** CSC operator Photoshop me lighting fix, face bright, daag-dhabbe kam karta hai bina quality loss ke. App ka naive brightness/blur filter result kharab deta hai — face washed/plastic, skin tone bigad jata hai, quality girti hai.
**Goal:** Ek tap "Studio Light" preset jo Indian skin tones par natural lage, print par Photoshop jaisa result de, aur kabhi identity na badle.

---

## 0. Golden Rules (non-negotiable)

1. **Fairness nahi, lighting fix hai.** Skin ko gora karna goal NAHI hai. Goal hai: underexposed/shadow wala face sahi exposure par lana, asli skin tone barkarar rakh ke. Marketing copy me bhi "fair/glow" mat likho — "studio jaisi light" likho.
2. **Smooth tone, preserve texture.** Pores, til (mole), freckles, jhurriyan identity hain — kabhi erase mat karo. Sirf blotchy tone aur temporary daag (pimple, patchy shadow) kam karo.
3. **Non-destructive:** Original photo kabhi modify nahi hoti. Edits ek parameter list (edit graph) hain jo preview par GPU shader se aur export par ek hi baar full-resolution par apply hoti hai. Apple Photos yahi karta hai — isliye quality loss nahi hota.
4. **Single encode:** JPEG sirf final export par ek baar, quality 92–95. Beech me har step PNG/float buffer. Har JPEG save = quality loss.
5. **Face-aware, global nahi:** Brightness poori photo par nahi, sirf face/skin mask ke andar, soft edge ke saath. Background alag se white hota hai, use bright karne ki zaroorat hi nahi.
6. **Caps har jagah:** Har slider/preset ki hard limit hai taaki operator zyada kheench ke face kharab hi na kar sake. Photoshop wala haath app me guardrail se aayega.

---

## 1. Indian Skin Tones — Design ke liye sach

- India me skin tone range bahut wide hai: Monk Skin Tone (MST) scale par lagbhag **3 se 10** tak. Ek hi "target brightness" sab par lagana galat hai — halki skin washed ho jayegi, gehri skin grey/ashy ho jayegi.
- **Undertones:** zyadatar warm/golden, kuch olive, kuch neutral. Warm undertone ko "correct" karke neutral karna = face beemar (sickly grey-green) lagta hai. White balance sirf camera ka color cast hataye, skin ka undertone nahi.
- **Camera bias:** Saste Android phones ka auto-exposure aksar bright background (deewar, khidki) dekh ke face ko underexpose kar deta hai, khaas kar gehri skin par. Isliye face-region metering/enhancement zaroori hai, global nahi.
- **Design rule:** Enhancement ka target **relative** rakho — "face ki median luminance ko usi photo ke sahi range me lao" — koi fixed "ideal skin color" value hardcode mat karo. Har tone apni jagah se thoda upar uthe, doosre tone me convert na ho.
- **Test matrix me har MST band ke subjects rakho** (Section 11), warna preset sirf halki skin par tune ho jayega.

### Skin luminance target bands (CIELAB L*, face skin median)
Ye starting values hain, real CSC photos par tune karna hai:

| Input face median L* | Matlab | Auto action |
|---|---|---|
| < 35 | Bahut dark / backlit | Shadow lift strong (+12–18 L*), noise check |
| 35–50 | Underexposed (sabse common CSC case) | Lift +8–12 L* |
| 50–65 | Theek hai | Halka lift +3–6 L*, sirf shadow side |
| 65–78 | Sahi exposure | Sirf tone even-out, brightness ~0 |
| > 78 | Overexposed / flash blown | Highlight rolloff, brightness mat badhao |

Cap: **ek photo me face median L* kabhi +18 se zyada mat badhao**, chahe slider full ho. Isse zyada = washed, identity change.

---

## 2. India me Common Camera Results (jo fix karna hai)

| Problem | Kyun hota hai | Fix (pipeline stage) |
|---|---|---|
| Face dark, background bright | Backlit khidki, auto-exposure background par | Face-mask shadow lift (Stage 4) |
| Ek side shadow, ek side bright | Side window / ek bulb | Localized tone equalization — dark side zyada lift (Stage 4b) |
| Peela (yellow) cast | Tubelight / purana bulb 2700K | White balance, skin-safe damping (Stage 3) |
| Neela/hara cast | CFL/LED sasta bulb, deewar ka rang | White balance (Stage 3) |
| Forehead/naak par safed chamak | Direct flash, oily skin, tez dhoop | Highlight rolloff + local desaturate (Stage 5) |
| Aankhon ke neeche kaale gaddhe | Upar se bulb (overhead light) | Under-eye region halka lift, cap ke saath (Stage 4b) |
| Grain/noise, rang ke dhabbe | Low light, high ISO, sasta sensor | Denoise sirf chroma + halka luma (Stage 2) |
| Face soft/blurry | Sasta lens, haath hila, beauty mode pehle se | Halki sharpening export par (Stage 8), blur fix nahi hota — retake hint |
| Skin pehle se plastic | Phone ka beauty mode default on | Capture guidance: beauty mode off karne ko bolo; aur smoothing mat lagao |
| Rang pheeke (washed colors) | Sasta ISP, zyada compression | Halki saturation/vibrance, skin mask ke bahar zyada (Stage 6) |
| Lal aankhein / flash shadow deewar par | Direct flash | Capture guidance; bg replace se shadow jata hai |

**Prevention > correction:** Camera screen par Hindi hints do — "Khidki ki taraf munh karo", "Light kam hai, bahar ki roshni me kheecho", "Flash band karo", "Beauty mode band karo". Aadhi problem capture par hi khatam hogi.

---

## 3. Pipeline Overview

```
Original photo (full res, untouched, app cache me)
   │
   ├─ Analysis (downscaled copy 512px par, fast):
   │    ML Kit Face Detection → face box, landmarks, contours
   │    ML Kit Selfie Segmentation → person mask (confidence 0–1)
   │    Skin mask = person mask ∩ face region − eyes/lips/brows/hair
   │    Stats: face median L*, shadow/highlight %, color cast estimate,
   │           left-right luminance difference, noise estimate
   │
   ├─ Auto preset calculate (stats se parameters, Section 7)
   │
   ├─ Preview render (GPU shader, screen resolution, real-time sliders)
   │
   └─ Export render (full crop resolution, ek baar, Section 9)
        → single JPEG encode → sheet layout → print
```

**Color space rule:** Saari tonal processing **CIELAB ya YCbCr** me karo — luminance (L/Y) alag, color (a,b / Cb,Cr) alag. RGB me brightness badhane se hue shift hota hai (skin narangi/gulabi ho jati hai). LAB me sirf L badhao to rang barkarar rehta hai. Ye ek decision result ki quality aadhi tay karta hai.

---

## 4. Stages Detail

### Stage 1 — Decode + Orientation + Crop
- EXIF orientation apply karo, original pixels ko kabhi resize karke edit mat karo.
- Face detection se auto-crop 35×45mm ratio (7:9), head height frame ka 70–80% (passport) — form presets ke hisaab se alag.
- Crop region full resolution se lo. Agar crop 800px wide se kam hai to warning: "Photo chhoti hai, paas se kheecho" (print blurry hoga).

### Stage 2 — Denoise (sirf jab zaroorat ho)
- Noise estimate zyada ho tabhi chalao (low-light photos).
- **Chroma noise** (rang ke dhabbe) zyada saaf karo, **luma noise** (grain) halka — zyada luma denoise = plastic skin.
- Edge-preserving filter (bilateral/guided) use karo, Gaussian blur nahi.
- Cap: denoise strength auto, slider mat do (operator overuse karega).

### Stage 3 — White Balance / Color Cast Fix
- Cast estimate: background deewar (person mask ke bahar) agar halki/neutral hai to uska rang illuminant ka signal hai. Face skin ke a*/b* median bhi signal hai lekin undertone bachana hai.
- Correction **damped** rakho: estimated cast ka sirf 50–70% hatao. 100% hatane se warm Indian skin grey ho jati hai.
- Dead-zone: cast chhota ho to kuch mat karo (har photo ko "fix" karna bhi galti hai).
- Slider: "Rang" (cool ↔ warm), range chhota (±15% gain), default auto value.

### Stage 4 — Face Lighting (core feature)
**4a. Shadow lift / exposure (face mask ke andar):**
- Tone curve sirf shadows-midtones uthaye, highlights ko chhue nahi:
  `L' = L + lift × (1 − L/100)² × maskWeight` jaisi soft curve (L 0–100 scale).
- Lift amount Section 1 ki band table se auto, slider "Roshni" se ± adjust, hard cap +18 L* median.
- Mask edge feather bada rakho (face width ka ~8–12%) taaki halo na bane.

**4b. Side-shadow equalization (ek side dark):**
- Face ko left/right half me baant ke median L* compare karo. Fark > 6 L* ho to dark side ko extra lift do, Gaussian-weighted smooth correction map se (koi hard line nahi).
- Under-eye: landmarks se aankhon ke neeche chhota region, max +6 L* lift. Zyada = nakli lagega.
- Ye Photoshop ke dodge tool ka automated version hai — yahi CSC wale ko sabse zyada chahiye.

**4c. CLAHE (optional, halka):**
- Local contrast ke liye LAB ke L channel par CLAHE, clipLimit 1.5–2.0, tile 8×8, sirf 30–50% opacity blend.
- Zyada CLAHE = gritty skin, noise badhta hai, daag aur dikhte hain. Default OFF rakho, "Studio" preset me halka ON test karo.

### Stage 5 — Highlight / Chamak Control
- Forehead/naak ke blown pixels (L* > 92, saturation kam) par soft rolloff: highlights ko compress karo, pure white ko halka neeche lao.
- Jo pixel pehle se pure white (255,255,255) hai usme detail wapas nahi aayegi — sirf chamak kam dikhegi. Capture hint hi asli fix hai.

### Stage 6 — Color / Vibrance
- Saturation global +0–8% max, **vibrance** style (pheeke rang zyada, pehle se saturated skin kam) taaki skin narangi na ho.
- Skin mask ke andar saturation change aadha rakho; kapdon/background par poora.
- Slider: "Rang gehra" 0–100, default 20–30.

### Stage 7 — Daag-Dhabbe / Skin Tone Even-Out (frequency separation)
Photoshop wala sahi tarika, automated:
1. **Low frequency** = edge-preserving blur (bilateral/guided, radius face width ka ~1.5–2.5%) — isme tone/color hai.
2. **High frequency** = original − low — isme pores/texture hai. **Ise kabhi mat chhuo** (ya max 10–15% kam karo).
3. Low frequency ko skin mask ke andar halka smooth/even karo (blotchy patches, patchy pigmentation kam hoga).
4. Result = evened low + original high. Pores dikhenge, tone saaf lagega — plastic nahi.
- **Blemish spot reduction:** Chhote dark/red spots jo aas-paas ki skin se tez alag hain, unhe low-frequency value ki taraf 40–60% blend karo. Poora gayab mat karo (identity + form photo me zyada safai rejection risk).
- **Protect list:** til/mole (bade, dark, stable), freckles, jhurriyan, beard/moustache area, lips, eyes, brows, hairline — in par smoothing zero. Skin mask se ye regions pehle hi bahar rakho (landmarks/contours se).
- Slider: "Saaf skin" 0–100, default 35, hard cap par bhi texture 85%+ barkarar.

### Stage 8 — Sharpening (export par, ek baar)
- Unsharp mask halka: radius 0.8–1.2px (export resolution par), amount 40–70%, threshold 2–3 (noise sharpen na ho).
- Eyes/brows/hair par zyada, skin par kam (mask-weighted) — Photoshop wale yahi karte hain.
- Preview par sharpening mat dikhao (screen par zyada lagega), sirf export/print par.

### Stage 9 — Background Replace + Edge Quality
- Person mask (ML Kit confidence) ko threshold + feather (1–2px export scale par) karo.
- **Edge decontamination:** Baalon/kandhe ke kinare par purane background ka rang (peeli deewar) chipka rehta hai. Edge pixels ka rang andar ki skin/kapde ke rang ki taraf halka shift karo, warna white bg par peela halo dikhega.
- Background pure white #FFFFFF (passport) ya halka blue (form ke hisaab se preset). Gradient/shadow bilkul nahi — official photo me reject hota hai.
- Mask fail ho (confidence kam, baal kate) to "Normal" (original bg) fallback suggest karo, zabardasti cut mat karo.

---

## 5. Masks — Sabse Important Hissa

| Mask | Source | Use |
|---|---|---|
| Person mask | ML Kit Selfie Segmentation (Android) / Vision person segmentation (iOS) | Background replace |
| Face box + landmarks | ML Kit Face Detection (contours mode) | Crop, under-eye, protect regions |
| Skin mask | Person ∩ face ellipse − eyes/lips/brows/hair/beard | Lighting, even-out sirf yahan |
| Hair mask | Person − skin − kapde (approx) | Sharpening, edge quality |

- ML Kit Selfie Segmentation ~4.5MB app size badhata hai, single-image mode use karo (stream nahi). Mask raw size chhota hota hai (256×256) — upscale + guided refine karo edge ke liye.
- Face detection input kam se kam 480×360, face 100×100px+ (contours ke liye 200×200+) — analysis copy itni rakho.
- **Expo Go me ye native modules nahi chalenge** — EAS development build lagega. Spike me pehle yahi prove karo.

---

## 6. Non-Destructive Edit Graph (Apple wala model)

```ts
type EditParams = {
  preset: 'normal' | 'studio' | 'bright';
  exposureLift: number;      // 0..1, cap ke andar
  shadowEqualize: number;    // 0..1
  highlightRoll: number;     // 0..1
  whiteBalance: number;      // -1..1 (cool..warm), auto se offset
  vibrance: number;          // 0..1
  skinEven: number;          // 0..1, texture preserve cap ke saath
  blemishReduce: number;     // 0..1
  bg: 'white' | 'blue' | 'original';
  crop: { x: number; y: number; scale: number }; // original coordinates me
};
```
- Original file + EditParams JSON save karo. Preview = shader se live render. Export = wahi params full-res par ek pass.
- Undo/reset = params reset, photo kabhi degrade nahi hoti. Operator 10 baar slider ghumaye, quality wahi.
- **Preview resolution:** screen size (~1080px wide) par render karo sliders ke liye (60fps), export full crop resolution par. Dono ka result visually same hona chahiye — shader ek hi rakho, sirf resolution alag.

---

## 7. Presets + Sliders (Operator UX)

**3 bade preset button (Hindi):**
1. **Normal** — sirf crop + bg, koi enhancement nahi (official strict photo ke liye)
2. **Studio Light** (default) — auto lighting fix + halka even-out, natural
3. **Zyada Roshni** — dark photo ke liye strong lift, caps ke andar

**Sliders (preset ke neeche, kam rakho):** Roshni | Saaf Skin | Rang
Har slider 0–100, default preset se aata hai, hard cap Section 4 wali limits se upar nahi jayega chahe 100 ho.

**Before/After:** Photo par ungli rakho to original dikhe (press-hold compare). Operator ko customer ko dikhana hota hai — ye feature trust banata hai.

---

## 8. Guardrails / Quality Gates

- Face median L* lift cap +18; skin saturation change cap; smoothing par texture ≥85% preserve.
- Highlight clipping check: export me face ke 2% se zyada pixel pure white hon to warning "Chamak zyada hai, flash band karke dobara kheecho".
- Shadow clipping: face ke 5%+ pixel pure black hon to "Light bahut kam hai" retake hint (lift se noise hi badhega).
- Blur check: Laplacian variance kam ho to "Photo dhundli hai" warning — enhancement blur fix nahi karta, jhoothi ummeed mat do.
- Ek se zyada face / face nahi mila / aankhein band (classification) → saaf Hindi message, aage mat badho.
- **Official photo warning:** Kuch official uploads (passport ICAO) me altered photo reject ho sakta hai. "Normal" preset isiliye hai; Studio preset aam CSC print/form ke liye hai. App me ek line note rakho.

---

## 9. Export / Print Quality (No Quality Loss)

| Item | Spec |
|---|---|
| Working color space | sRGB (phone photo yahi hoti hai); LAB sirf processing ke liye, wapas sRGB |
| Single photo export | 35×45mm @300 DPI = **413×531px** minimum; digital upload preset **630×810px** JPEG |
| Sheet 4×6 inch @300 DPI | 1200×1800px |
| Sheet A4 @300 DPI | 2480×3508px |
| Intermediate | PNG / float buffer, kabhi JPEG nahi |
| Final encode | JPEG quality 92–95, ek baar. Form KB-limit presets me quality binary-search se target KB ke neeche, resolution preset ke hisaab se |
| Resize filter | Downscale: Lanczos/area-average. Upscale: mat karo — photo chhoti ho to warning do, AI upscale MVP me nahi |
| DPI metadata | 300 DPI tag set karo (printer driver size sahi samjhe) |
| Sharpening | Export resize ke BAAD, print size par (Stage 8) |

**Quality loss ke asli culprit (Claude dhyan de):** baar-baar JPEG save, chhoti preview ko export karna, RGB me brightness, global blur smoothing, aur sheet ko kam DPI par render karna. Pipeline in paanchon ko rokta hai.

---

## 10. Tech Implementation (React Native + Expo)

- **GPU preview + export:** `@shopify/react-native-skia` — RuntimeShader (SkSL) me tone curve, mask blend, vibrance; ColorMatrix chhote adjustments ke liye. Ek hi shader preview/export dono par.
- **Frequency separation / bilateral:** Skia shader me do-pass (blur low + detail add-back) ya native module (Kotlin/Swift) me OpenCV-free implementation. Pehle shader spike karo; low-end Android (2GB RAM) par export time measure karo, target <2 second/photo.
- **ML:** ML Kit Face Detection + Selfie Segmentation native modules (Android), Vision framework (iOS). Expo config plugin + EAS dev build zaroori.
- **Analysis stats:** Downscaled 512px copy par JS/native me histogram/median — fast, battery kam.
- **Memory:** Full-res photo (12MP+) ko poora float buffer me mat rakho low-end par; crop region par kaam karo (passport crop photo ka chhota hissa hai), tiles me process karo agar zaroorat pade.
- **Offline:** Sab on-device, koi API cost nahi, photo phone se bahar nahi — privacy marketing point.

---

## 11. Testing Matrix (bina iske preset tune mat karo)

**Subjects:** MST 3–10 har band se kam se kam 2 log; mard/aurat; beard, chashma, dupatta/hijab, pagdi, safed baal, bacche, buzurg.
**Phones:** ₹8–12k Android (Redmi/Realme/Vivo low-end — CSC ki asli duniya), mid Android, iPhone.
**Light:** khidki side-light, overhead tubelight, peela bulb, bahar tez dhoop, shaam kam light, flash on.
**Har photo par check:** skin tone asli raha? washed/grey to nahi? pores dikh rahe? til gayab to nahi? kinare par halo? print par (screen par nahi) result kaisa?
**Print test:** Epson/Canon/HP inkjet par 4×6 sheet print karke dekho — screen par sahi lagne wala print par dark aata hai aksar; print ke liye halka sa extra lift (+3–5 L*) preset me rakho aur test se confirm karo.

**Acceptance criteria (MVP):**
1. Underexposed face (L* 35–50) Studio preset se natural bright, tone change nahi.
2. Gehri skin (MST 8–10) grey/ashy nahi hoti, halki skin (MST 3–4) washed nahi hoti.
3. Side shadow fark aadha se kam ho jata hai, koi hard line nahi.
4. Pores/til/beard texture print par dikhta hai, plastic look nahi.
5. White bg par kinare saaf, peela halo nahi.
6. Low-end Android par preview slider smooth, export <2s.
7. Original photo kabhi modify nahi hoti; reset par exact original wapas.

---

## 12. Claude Build Order (spike first)

1. **Spike 1:** EAS dev build + ML Kit face/segmentation chalao asli low-end Android par (Expo Go nahi chalega).
2. **Spike 2:** Skia shader me LAB L-lift + skin mask blend, ek dark photo par result dikhao.
3. **Spike 3:** Frequency separation shader, texture preserve check karo zoom karke.
4. Phir: auto preset stats se, sliders, presets, before/after.
5. Phir: export pipeline (single encode, 300 DPI sheet) + print test.
6. Sabse baad: backend/admin/subscription (architecture-plan.md ke hisaab se).

**Mat banao:** fairness filter, face reshape/slim, eye enlarge, generative AI face change, cloud enhancement MVP me. Ye identity badalte hain, form reject + trust khatam.

---

## Sources / References
- ML Kit Selfie Segmentation (Android): https://developers.google.com/ml-kit/vision/selfie-segmentation/android
- ML Kit Face Detection (Android): https://developers.google.com/ml-kit/vision/face-detection/android
- Adaptive portrait enhancement, LAB/HSV face statistics, localized skin-tone equalization: https://jocsai.com/index.php/jcsai/article/download/197/195/387
- CLAHE on luminance channel only (LAB/YCrCb), skin tone protection: https://my-webcamtest.com/blog/contrast-limited-adaptive-histogram-equalization-material-34221/
- Frequency separation — smooth tone, preserve texture: https://www.affinity.studio/blog/frequency-separation-explained
- Monk Skin Tone scale, India annotation study: https://lacuna.dev.tiptreesystems.com/work/consensus-and-subjectivity-of-skin-tone-annotation-c2pr
- India passport photo 35×45mm / 630×810px spec: https://www.pixpassport.com/india-passport-photo-editor
