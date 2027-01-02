# Structon The Game 🏗️

> **Du är byggherren. Beställ, grunda och res konstruktioner i 3D – och stå till svars när lasterna kommer.**

Spela spelet direkt i webbläsaren eller på mobilen:  
👉 **[Spela Structon The Game Online](https://fredriklaven-ai.github.io/structon-the-game/)**

---

## 🎮 Om spelet

I **Structon The Game** följer du Liv Marén i berättelsen *Ner till berg*. Akt I har fyra uppdrag som leder dig genom de första köpen och byggena. Uppdragen ligger i `data/missions.json`.

Du är **byggherren** och fastighetsutvecklaren. Du kör din bil genom en förenklad Stockholms innerstad med vatten kring öarna, tätare gator och stadsdelar som Norrmalm, Södermalm, Kungsholmen och Gamla stan. Den innersta delen kring Centralstationen, Vasagatan, Centralplan och Kungliga slottet är mer igenkännbar, men kartan är inte inmätningsriktig. I staden säljs rivna tomter. Utanför staden säljs exploateringsområden, och där krävs exploateringsavtal innan bygget får börja. Sedan väljer du användning och projekterar huset: stomme, våningar, bjälklag och strävor. Projekteringsgruppen reser konstruktionen i 3D. Godkända hus står kvar i staden och ger hyra medan du kör och bygger. En hyresmånad är en minut i spelet. Kostar ett bygge mer än kassan rymmer blir resten en skuld som betalas med halva hyran. Spelet har ingen strid, inga vapen och ingen brottslighet. Grafiken är en mer detaljerad webbläsarstad i Three.js, inte en storfilmproduktion. Kampanjuppdragen finns kvar i menyn. Bärverksreglerna är desamma som tidigare: stomme, mark, laster, Hammurabi och besiktning.

### 🌟 Funktioner
- **Vägvisning i staden**: Välj en tomt på kartan (M) eller tryck *Visa väg* på fastighetsmarknaden. Rutten syns på minikartan, nästa sväng står uppe till vänster och pilar på gatan visas de sista 40 metrarna före varje sväng. Vägen räknas om om du kör fel.
- **Kör-HUD**: Kassa och hyra uppe till höger, minikarta och gatunamn nere till vänster och fart nere till höger. Samtal och sms visas vid minikartan. Under 15 km/h vid en tomt öppnar E tomten. Esc öppnar pausmenyn med fastighetsmarknad, Arkivet, sandlåda och inställningar, där pilar hela vägen kan slås på. Koden ligger i `js/game/drive-hud/` och typsnittet IBM Plex Sans har licensen SIL OFL.
- **3D-vy med Three.js**: Orbitkamera, skuggor, geologisk genomskärning och stommar med noder i x, y och z. Byggplanet flyttas i djupled med [ ] eller djupknapparna.
- **Byggherrens strategi**: Budget, målhöjd, materialval, grundläggning och lastfall. Invigning kräver Hammurabi-intyg.
- **Realistisk bärverksmotor**: 3D-fjäderverk med laster och stabilitet i x, y och z. Spänningar (drag, tryck, knäckning) visas i realtid med färgkodad heatmap.
- **Flera Byggnadsmaterial**:
  - 🧱 **Platsgjuten betong**: Hög tryckhållfasthet för grundplattor och källare.
  - 🏢 **Armerad betong**: Tål både högt tryck och dragkrafter för pelare och bjälklag.
  - 🏗️ **Konstruktionsstål**: Extremt starkt och styvt för höga skyskrapor och långa spännvidder.
  - 🪵 **Trä / Limträ**: Lätt, prisvärt och flexibelt för villor och takstolar.
  - 🧱 **Murat tegel**: Klassiskt med god tryckhållfasthet.
  - 📐 **Strävor & Kryssförband**: Diagonala stag mot vind- och jordbävningssvaj.
  - 📍 **Betongpålar**: Djupgrundläggning som slås genom lera ner till fast berg för att hindra skred.
- **Naturkrafter & Miljölaster**:
  - 🌪️ Höjdberoende vindprofil och stormbyar.
  - 🌧️ Ösregn, vattenansamling och försvagning av lerjord.
  - 🌋 Jordbävningar (Richter-skala) med seismiska vågor.
  - ⚠️ Jordskred vid kraftigt regn på känslig lerjord.
- **6 Kampanjnivåer + Sandlådeläge**:
  1. *Villa Solbacken* (2-plansvilla i trä och betong)
  2. *Kvarteret Teglet* (4-vånings bostadshus)
  3. *Nordic Tech Tower* (10-våningars kontorstorn)
  4. *Skyline Spire* (68m skyskrapa mot orkan)
  5. *Grand Skyport Terminal* (36m spännvidd på skredkänslig mark)
  6. *Burj Structon* (105m megaskyskrapa)
  7. *Sandlådeläge* (Fri byggnad med anpassningsbara katastrofsliders)
- **Kuperad geologi**: Markyta och urberg varierar som riktig natur och fortsätter utan avbrott åt sidorna. Vissa nivåer har djupa klyftor, vatten, bergssprickor och tunnlar. Bergvolymen ovanför en tunnel måste bära husvikten – för tunn täckning rasar taket.
- **Mobil Touch-First UI & Ljud**:
  - Nyp-för-zoom, panorering och magnetisk nod-snäppning.
  - 100% syntetiserat proceduriellt Web Audio-ljud.

---

## 🛠️ Lokal utveckling & körning

Kör projektet lokalt med Node.js:

```bash
git clone https://github.com/fredriklaven-ai/structon-the-game.git
cd structon-the-game
node server.js
```

Öppna sedan `http://localhost:3000` i webbläsaren!

Three.js (MIT) ligger i `js/vendor/` så spelet fungerar utan extra byggsteg och kan publiceras på GitHub Pages.

### Grafik i 3D-staden

Staden ritas av modulerna i `js/game/city-render/`: himmel och ljus, PBR-material, fasader i verklig fönsterskala med egen bottenvåning, gatumiljö och efterbehandling. Texturerna är CC0 från Poly Haven och licenserna står i `img/city/LICENSES.md`.

- **Grafik**: Låg, Mellan eller Hög. Nivån väljs automatiskt och sänks om bilden hackar. *Grafik* under Inställningar i pausmenyn eller `?quality=low|medium|high` låser valet.
- **Ljus**: gryning, dag, sen eftermiddag (standard), regn och blå timmen. Berättelsen styr ljuset. Byt med *Ljus* under Inställningar eller lås det med `?mood=gryning|dag|sen_eftermiddag|regn|bla_timmen`.
- **Mätning**: `?stats=1` visar bildfrekvens, ritanrop och trianglar mot nivåns budget.
- **Ny stad i verklig skala**: `?stad=ny` öppnar City med vägar till alla sex tomter. Kartdatan ligger i `js/game/new-city/map-data.js`, och `placeFor()` i `map.js` slår upp manusets `plotId` och `landmarkId`. `?stad=ny&mat=1` kör mätsträckan start → Centralplan → Hamnläget → Cityläget och sammanfattar ritanrop och trianglar. Hela akt I går att spela där: uppdragen och vägvisningen leder till angöringsfickorna och samtalen i bilen sprids ut över sträckan. Två extra samtal fyller de längsta sträckorna och hoppas över på den gamla kartan, där körningarna är kortare.
- **Körning i nya staden**: S bromsar och backar sedan, mellanslag är handbroms och R ställer bilen i närmaste körfält och C växlar till en högre kamera.
- **Kvarter i nya staden**: `js/game/new-city/blocks.js` delar kvarteren i 60 hus som byggs med fasaderna i `city-render`. Centralstationen, Centralplan, slottet och Cityläget finns i `new-city/landmarks.js`.

Renderingen är oberoende av kartan. `legacy.js` och `legacy-map.js` kopplar in den nuvarande staden. En ny karta använder `CityRenderer` direkt:

```js
import { CityRenderer, createNetwork, placeStreetFurniture } from './city-render/index.js';

const network = createNetwork([{ x1: 0, z1: 0, x2: 200, z2: 0, kind: 'main' }]);
const gfx = new CityRenderer(scene, camera, renderer, { mood: 'dag' });
gfx.build({
    network,
    bounds: { x0: -100, x1: 300, z0: -100, z1: 100 },
    groundAt: (x, z) => 'pavement', // null ger vatten
    buildings: [{ x0: 10, x1: 28, z0: 10, z1: 24, floors: 5, style: 'classic' }],
    furniture: placeStreetFurniture(network)
});
gfx.setMood('regn', 2); // tonar över på två sekunder

// Varje bildruta:
gfx.follow(car, state, gfx.tick());
gfx.render(state);
```

Bilen skapas med `gfx.makeCar()` och läggs i scenen. `state` är `{ x, z, heading, speed }`. Hus är axelparallella rektanglar i meter, med +x åt öster och +z åt norr.
