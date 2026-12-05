<div align="center">

<img src="assets/icons/ios-light.png" width="110" alt="iCare app icon" />

# iCare

**Your gentle medication companion.**
Reminders that learn your routine, a medicine label scanner, and friendly answers when you need them.

![Expo SDK 54](https://img.shields.io/badge/Expo-SDK%2054-1D3348?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-4F7B9C?logo=react&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-7DB096?logo=fastapi&logoColor=white)
![Platform](https://img.shields.io/badge/platform-Android-F2CE78)
![Tests](https://img.shields.io/badge/tests-Jest%20%2B%20pytest-EC9784)

<img src="docs/screenshots/welcome.png" width="200" alt="Welcome screen" />&nbsp;
<img src="docs/screenshots/today.png" width="200" alt="Today screen" />&nbsp;
<img src="docs/screenshots/rhythm.png" width="200" alt="Your rhythm screen" />

<img src="docs/screenshots/add.png" width="200" alt="Add medication screen" />&nbsp;
<img src="docs/screenshots/ask.png" width="200" alt="Ask iCare chat" />&nbsp;
<img src="docs/screenshots/nearby.png" width="200" alt="Nearby pharmacies" />

</div>

## Features

| | Feature | What it does |
| :---: | --- | --- |
| 🔔 | **Reminders** | Weekly notifications with a "Mark as taken" button, and a Today screen with your progress, the next dose and the day's schedule. |
| 📈 | **Your rhythm** | Learns when you actually take each medicine, shows your daily activity and streak, and offers to move a reminder to a better time. |
| 📷 | **Label scanner** | Photograph a box: the API reads the brand name and looks up its label on openFDA. |
| 📍 | **Nearby pharmacies** | Pharmacies around you, from OpenStreetMap. |
| 💬 | **Ask iCare** | A symptom guide in a chat (educational only, not a diagnosis). |

**Built with:** Expo / React Native app · FastAPI backend · a YOLO brand detector for the scanner · a small bandit model for time suggestions · a symptom classifier for Ask iCare. The UI follows a custom Figma design (Care Blue, Cream and Butter, Fredoka + Nunito).

## Run it

You need two terminals: one for the API, one for the app. The phone and the
computer must be on the **same Wi-Fi**.

### 1. The API (Python 3.11)

```powershell
cd api
py -3.11 -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt        # includes PyTorch for the scanner: large
uvicorn server:app --host 0.0.0.0 --port 8000 --reload
```

Check it: open http://localhost:8000/health (should say `{"status":"ok"}`) and
http://localhost:8000/docs to try each endpoint.

`--host 0.0.0.0` matters: without it the phone can't reach your computer. If
Windows asks whether to allow Python through the firewall, allow it on
private networks.

### 2. Point the app at the API

Find your computer's address with `ipconfig` (the IPv4 address of your Wi-Fi
adapter, e.g. `192.168.0.119`), then create `.env` in the project root:

```
EXPO_PUBLIC_API_URL=http://192.168.0.119:8000
```

(`.env.example` shows the format. `.env` isn't committed.) Restart Expo after
changing it.

### 3. The app

```powershell
npm install
```

The app uses a **development build** (`expo-dev-client`), not Expo Go.
Expo Go from the app stores only runs the newest Expo SDK, and this project
is on SDK 54, so scanning the QR code with Expo Go fails with an SDK
mismatch.

**Android emulator (no phone needed).** Open Android Studio → Device
Manager, or start the one already set up:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\emulator\emulator.exe" -avd iCare_Pixel
```

**Build and install** (first time, or after `app.json` plugins or native
packages change; the first build takes about 20 minutes):

```powershell
npx expo run:android      # emulator running, or a phone plugged in with USB debugging
```

Needs `JAVA_HOME` pointing at a JDK 17 and `ANDROID_HOME` at the Android
SDK (`%LOCALAPPDATA%\Android\Sdk`).

**Day to day**, with the app already installed:

```powershell
npm run dev
```

then open iCare on the emulator or phone. `npm run dev` starts the bundler
in offline mode. Without it, the bundler checks Expo's online services on
every load, which can be slow enough that the app gives up with
`SocketTimeoutException: timeout`.

**iPhone:** needs a development build from EAS
(`npx eas build --profile development --platform ios`), which requires a
paid Apple Developer account.

**Emulator location:** the emulator defaults to California. To search
pharmacies near Abu Dhabi:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" emu geo fix 54.5394 24.3459
```

Rebuild (step above) whenever `app.json` plugins or native packages change.
This version added the `expo-location` plugin, so **an old development build
must be rebuilt once**. JavaScript-only changes just reload.

## Tests

```powershell
npm test                                   # app: logic, services, screens
cd api; .venv\Scripts\python -m pytest     # API
```

The API tests don't need PyTorch: `pip install -r requirements-dev.txt` is
enough. They replace the scanner models and the internet services with fakes.

## How it's organised

```
App.js                     fonts, navigation (stack + tabs), notification setup
src/
  config.js                API address and timeouts
  lib/time.js              local-time helpers (pure)
  domain/reminder.js       the reminder model and its rules (pure)
  domain/insights.js       progress, activity, streak and time hints (pure)
  storage/reminders.js     the only code that touches stored reminders
  storage/profile.js       the user's first name and onboarding flag
  services/
    ReminderService.js     use cases: create, take, change time, delete
    NotificationService.js OS notifications only
  RL/bandit.js             learns the usual time a dose is taken
  api/client.js            every call to the backend
  ui/theme.js              design tokens from the Figma brand page: colours,
                           Fredoka / Nunito type, radii, shadows
  ui/iconData.js           the Figma icon set as path data (drawn by Icon)
  ui/components.js         shared Icon, chips, buttons, Toggle, cards, ActionBar...
  ui/motion.js             shared animations (respect "Reduce motion")
  ui/TabBar.js             floating tab bar with the Scan button
  pages/                   screens: UI only, they call services
    Welcome, Today, Rhythm, Scanner, ScanResult, Ask, Nearby, AddMedication
assets/figma/              SVG art exported from the Figma file
__tests__/                 Jest tests

api/
  server.py                app setup
  settings.py              config from environment variables
  routers/                 HTTP endpoints
  ocr/                     brand detection and openFDA lookup
  pharmacy/                OpenStreetMap lookup
  tests/                   pytest tests
model/                     symptom model and its training script
```

Rules the code follows: screens don't touch storage or notifications
directly; screens take colours, fonts and spacing from `ui/theme.js` and
build from `ui/components.js` instead of hand-styling; pure logic lives in `lib/` and `domain/` and has unit tests; times
are always local time.

## API settings

All optional, as environment variables:

| Variable | Default | What it does |
| --- | --- | --- |
| `ICARE_CORS_ORIGINS` | `http://localhost:8081` | Browser origins allowed (the phone app doesn't need CORS) |
| `ICARE_OVERPASS_URLS` | overpass-api.de, then a mirror | Map servers for pharmacies, tried in order |
| `ICARE_OVERPASS_TIMEOUT` | `20` | Seconds to wait for each map server |
| `ICARE_PHARMACY_CACHE_S` | `600` | How long pharmacy results are reused |
| `ICARE_MAX_UPLOAD_MB` | `10` | Largest photo accepted |
| `ICARE_OCR_WEIGHTS` | `api/ocr/weights/best.pt` | Brand detector weights |

## Medical disclaimer

iCare is a student project. The symptom guide's results are not a diagnosis, and openFDA
labels are US labels that may not match medicines sold elsewhere. Always
check with a pharmacist or doctor.
**AI‑Powered Prescription Reminder Mobile Application**

A smart, offline‑first mobile app that helps users take their medication on time. iCare goes beyond fixed alarms by learning from user behavior and suggesting better reminder times using lightweight reinforcement learning.

---

## Overview

Most reminder apps fire alerts at static times. Real life isn’t static.

iCare adapts. It observes when users actually take their medication and gradually adjusts reminder timing to better match their routine. The result is higher adherence with zero manual tweaking.

Developed as a **final year capstone project** for the **BSc in Software Engineering** at **Al Ain University**.

---

## Core Features

### Medication Reminders

* Create reminders with medication name, type, dosage, days, and time
* Fully offline storage
* Simple flow designed for non‑technical users

### Adaptive Reminder Intelligence

* Lightweight reinforcement learning (Q‑learning inspired bandit)
* Learns preferred time offsets (early / late)
* Improves suggestions over time based on real intake behavior
* No cloud, no heavy ML frameworks

### Intake Tracking

* Mark medication as taken
* Daily intake history stored locally
* Intake timing used as feedback for learning

### Dashboard

* Clear separation of today’s reminders
* Time‑based grouping
* Swipe‑to‑delete support

---

## How the Learning Logic Works

1. Each reminder starts with a base time
2. Small offsets are tested (±15–30 minutes)
3. If a user consistently takes medication closer to an offset, it receives a higher reward
4. Over time, the system suggests a better reminder time
5. The user always stays in control

Learning logic is implemented locally in `bandit.js` using an epsilon‑greedy strategy.

---

## Tech Stack

**Mobile**

* React Native
* Expo
* React Navigation

**Storage**

* AsyncStorage (offline‑first)

**Logic / AI**

* Reinforcement learning (bandit approach)
* Pure JavaScript implementation

---

## Project Structure

```
iCare/
├── App.js
├── src/
│   ├── pages/
│   │   ├── Dashboard.js
│   │   └── AddSchedule.js
│   └── lib/
│       └── bandit.js
├── assets/
```

---

## Installation

```bash
git clone https://github.com/Shahd3/iCare.git
cd iCare
npm install
npx expo start
```

Requires Node.js and Expo CLI.

---

## Scope

* Mobile application only
* Single user (patient‑focused)
* No doctor or caregiver roles
* Fully offline
* Designed for future extensions (OCR, chatbot, voice input)

---

## Academic Information

**University:** Al Ain University
**Degree:** BSc in Software Engineering
**Course:** Capstone Project
**Year:** 2025

### Team

* Abrar Hamdi
* Mohammed Tariq
* Shahd Alamoodi
* Umama Binte Sayed

**Supervisor:** Dr. Yazeed Ghadi

---

## License

Academic project. All rights reserved © 2025.
