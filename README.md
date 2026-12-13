<p align="center">
  <img src="src/assets/logo.svg" alt="TalkDraft logo" width="112" />
</p>

<h1 align="center">TalkDraft</h1>

<p align="center">
  Talk instead of type. Private voice dictation and meeting notes that run on your own computer.
</p>

<p align="center">
  Created and maintained by <a href="https://github.com/kartavyaxdd">kartavyaxdd</a>
</p>

---

Press a shortcut, speak, and your words appear wherever your cursor is. TalkDraft uses speech models
that run on your device, so there is no account to create and your audio doesn't have to leave your PC.

## Features

- **Dictate anywhere:** hold or tap a shortcut and speak into any app.
- **Works offline:** after a one-time model download, transcription runs on your computer.
- **Bring your own keys:** use OpenAI, Groq, Gemini and other providers instead, if you prefer.
- **Text cleanup:** optionally remove filler words and fix grammar with a local or cloud AI model.
- **Meeting notes:** record both sides of a call and turn the conversation into organized notes.
- **Action items to calendar:** send the tasks meant for you to Google Calendar. You approve each one,
  or let it add them automatically.
- **Voice assistant:** ask questions or edit selected text by voice.
- **11 interface languages.**

## Install

TalkDraft is built and tested on Windows 11. Look for an installer on the
[Releases](https://github.com/kartavyaxdd/talkdraft/releases) page. It isn't code-signed, so Windows may
show a warning when you run it. If there is no release yet, build it from source.

On first launch, allow the microphone, pick a shortcut and choose **Download models**.

## Build from source

You need [Node.js 24](https://nodejs.org) and Git.

```powershell
git clone https://github.com/kartavyaxdd/talkdraft.git
cd talkdraft
npm ci
npm run prebuild:win
npm run build:renderer
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npx electron-builder --win --config electron-builder.unsigned-win.json --publish never
```

The installer is written to `dist/`. To run the app in development, use `npm run dev`.

The macOS and Linux code is included but hasn't been tested in TalkDraft.

## Google Calendar

Calendar needs your own Google OAuth client:

1. In [Google Cloud Console](https://console.cloud.google.com), create a project and enable the Google Calendar API.
2. Set up the OAuth consent screen and add your account as a test user.
3. Create an OAuth client ID of type **Desktop app**.
4. Close TalkDraft and add these lines to `%APPDATA%\open-whispr\.env`:

   ```
   GOOGLE_CALENDAR_CLIENT_ID=your-client-id
   GOOGLE_CALENDAR_CLIENT_SECRET=your-client-secret
   ```

## Privacy

With local models, your audio and transcripts stay on your computer. If you choose a cloud provider, your
audio or text goes to that provider under your own key. The app goes online to download models, check for
updates and refresh its model list.

## Feedback

Found a bug or have an idea? [Open an issue](https://github.com/kartavyaxdd/talkdraft/issues).

## License

[MIT](LICENSE). TalkDraft is based on [OpenWhispr](https://github.com/OpenWhispr/openwhispr)
(© 2024 OpenWhispr Team) and is not affiliated with it. The Ribbon 1 speech model and the Text Edit
cleanup models are also OpenWhispr's.
