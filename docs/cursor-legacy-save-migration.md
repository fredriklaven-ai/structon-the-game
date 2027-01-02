# Cursor: verifiera bakåtkompatibilitet för företagssparningar

Arbeta på branchen `codex/legacy-company-save-migration` i `fredriklaven-ai/structon-the-game`. Ändra inte `main`, publicerad produktion eller befintliga sparfiler.

## Ändring

- Företagssparningar har nu `schemaVersion: 1`.
- En sparfil utan version migreras bara en gång.
- Ägda eller aktiva exploateringsprojekt från en äldre sparfil får sitt avtal registrerat utan retroaktiv kostnad eller extra byggdagar.
- Versionerade sparfiler behåller sin uttryckliga avtalslista. Fastigheter, kassa, slutförda projekt och hela aktiva projektobjektet bevaras.

## Verifiering

Kör från repo-roten:

```sh
node --test js/game/*.test.js
```

Kontrollera särskilt de tre nya fallen i `js/game/development.test.js`:
1. Äldre aktivt exploateringsprojekt behåller kassa, ägda/slutförda fastigheter, byggdagar, material och övrigt projektläge.
2. En versionerad sparfil utan avtal får inte ett avtal automatiskt.
3. En äldre stadstomt får inget exploateringsavtal.

Gör även en manuell kontroll med en kopia av en äldre `structon_company`-post i browser localStorage. Ladda spelet, kontrollera att aktivt projekt kan fortsätta, spara och ladda om igen. Jämför kassa, `daysUsed`, `orderedMaterials`, ägda/slutförda fastigheter och aktivt projekt före/efter. Radera eller skriv inte över användarens riktiga sparfil.

Rapportera kommandot och faktisk teststatus. Ändra inte migrationens policy utan att först visa vilken regression som kräver det.
