# Etheria: Telegram & Web 3D RPG — Project Handoff Context

This `GEMINI.md` file gives **Google Antigravity** / **Gemini CLI** full project context so development can continue seamlessly while keeping deployment/hosting on Google AI Studio (Cloud Run).

## Stack & Architecture
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 (`src/index.css`) + Three.js (`src/game/*`).
- **Backend (`server.ts`)**: Express server on port `3000` serving Vite middleware in dev (`npm run dev` via `tsx server.ts`) and `dist/` in prod (`npm start`).
- **Database & Auth**:
  - **Cloud SQL PostgreSQL** via Drizzle ORM (`src/db/schema.ts`, `src/db/users.ts`) for characters, runs, and global leaderboard.
  - **Firebase Auth (Gmail popup + redirect fallback)** & **Firestore** (`src/lib/firebase.ts`, `firestore.rules`, `firebase-applet-config.json`) for player profiles and quest journals.
- **Telegram Mini App & Bot**:
  - Webhook route `POST /api/telegram/webhook` with HMAC `x-telegram-bot-api-secret-token` verification and `initData` HMAC validation (`/api/telegram/verify`, `src/game/rules.ts`).
  - Auto-syncs webhook, menu button, and commands (`/start`, `/battle`, `/stats`, `/help`) on boot when `APP_URL` is `https://`.
- **AI Integrations (`src/server/gemini.ts`)**:
  - **Genie 4** (`models/genie-4`) live WebRTC worlds via `POST /api/genie/session` + `src/lib/genieClient.ts`.
  - **Gemini Embeddings** (`gemini-embedding-2`) for multimodal lore search (`POST /api/lore/search`), with automatic local catalog fallback (`searchLoreCatalogFallback`) when API quota is depleted.

## Key Gameplay & UI Systems
- **3D Engine (`src/game/RpgWorldCanvas.tsx`, `src/game/models.ts`)**:
  - Third-person 3D Citadel arena with enemy archetypes (`warden`, `wisp`, `brute`), combo scaling, Aether Nova (`Q`), Vitality Orbs, and Shield Block / Timed Parry (`Shift` / Right-Click).
  - **Custom `.glb` + Skeletal Animation Support**: `GLTFLoader` + `AnimationMixer` (`pickAnimationClipName` in `src/game/rules.ts`) loads user-uploaded hero & weapon `.glb` files persisted in IndexedDB (`src/lib/modelStorage.ts`) via `src/components/ModelStudioModal.tsx`.
- **Gesture Controls (`src/components/GestureOverlay.tsx`, `src/components/GameHud.tsx`)**:
  - Mobile & touch use fullscreen gestures (`user-select: none`, `touch-action: none`) instead of on-screen buttons: Left half = floating thumbstick; Right half = Tap (Attack), Double-Tap (Nova), Hold (Shield Block/Parry), Swipe (Directional Dash).
  - HUD uses a minimal top cluster + single unified `Меню світу` drawer (`Profile`, `Telegram Bot`, `Genie 4`, `Lore Search`, `3D Models (.glb)`).

## Rules & Verification Commands
- **Never** hardcode or expose secrets (`TELEGRAM_BOT_TOKEN`, `GEMINI_API_KEY`, `DATABASE_URL`) to client code.
- **Preserve** `firestore.rules` ownership guards and `server.ts` Express + Vite dev/prod entrypoint.
- **Verify changes before pushing back to GitHub / AI Studio**:
  - Unit tests: `npx --yes tsx --test src/game/rules.test.ts firestore.rules.test.ts`
  - Typecheck: `npm run lint` (`tsc --noEmit`)
  - Production build: `npm run build` (`vite build`)
