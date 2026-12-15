# SmartScanner

Intelligent Document Scanning & Data Extraction — enterprise React frontend for Canon CanoScan LiDE 300 workflows, OCR review, dynamic templates, validation, and analytics.

## Stack

- React 19 + Vite
- Tailwind CSS v4
- React Router
- Axios + Socket.IO client
- Lucide icons + Recharts

## Quick start

```bash
npm install
npm run bridge:install
npm run bridge
npm run dev
```

Open `http://localhost:5173`.

- Frontend: Vite React app
- Scanner bridge: `http://127.0.0.1:3920` (Windows WIA for LiDE 300)

If the bridge is offline, New Scan falls back to mock previews when `VITE_USE_MOCK_API=true`.

## Environment

Copy `.env.example` to `.env`:

| Variable | Purpose |
| --- | --- |
| `VITE_API_BASE_URL` | Express REST API |
| `VITE_SCANNER_BRIDGE_URL` | Local Windows TWAIN/WIA bridge |
| `VITE_SOCKET_URL` | Socket.IO OCR progress |
| `VITE_USE_MOCK_API` | Use in-memory mock adapters |

## Scanner note

The LiDE 300 is a USB flatbed without ADF. Browsers cannot talk to TWAIN/WIA directly. The UI calls a **local scanner bridge** HTTP API for device detection and sequential page scans.

## App areas

1. Dashboard
2. New Scan (3-column workspace)
3. Batch Scanning
4. OCR Processing
5. Document Library
6. Validation Queue / OCR Review
7. Reports & Analytics
8. Settings

## Scripts

- `npm run dev` — development server
- `npm run build` — production build
- `npm run preview` — preview production build
