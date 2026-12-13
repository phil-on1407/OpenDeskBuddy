![OpenDeskBuddy — eight desktop companions at sunset](docs/open-desk-buddy-banner.png)

# OpenDeskBuddy

Open your project, coding tools and focus playlist with a message to a 3D desktop companion. The desktop app is called **DeskBuddy**. It runs locally and offers optional AI chat, saved workspaces, focus sessions and developer notifications.

**0.4.0 development preview** · macOS Apple Silicon and Intel builds · Windows support under validation · English and Vietnamese

[Get started](#get-started) · [Workspaces](#open-a-workspace-from-chat) · [AI setup](#connect-an-ai-provider) · [Companions](#meet-the-companions) · [Development](#development-and-testing)

## Open a workspace from chat

Set up **Build app** once. Next time, double-click your buddy and say **“Let's build my app”**. DeskBuddy can open a new Codex thread for the project folder you chose and load your saved YouTube playlist in your default browser.

![The Workspaces page with a saved Build app setup](docs/qa/workspace-english.png)

1. [Connect an AI provider](#connect-an-ai-provider). Workspaces require a saved API key and a selected chat model.
2. Open **Workspaces** from the tray or right-click the mascot. Choose **Set up Build app** or **Start from scratch**.
3. Give the workspace a name and the phrase you want to use. For example, name it **Build app** and enter **Let's build my app**.
4. Choose **Codex** and optionally select your project folder. Replace the example YouTube search with a specific HTTPS video or playlist link. You can also add other installed apps, local folders and websites.
5. Leave **Open automatically when I ask** checked for a direct launch, or turn it off to review each request. Click **Save workspace**.
6. Click **Try in chat**. Type your phrase or tap the workspace shortcut to fill the message box, then send. Read the result to see which launch requests the operating system accepted and which failed.

You can edit, delete or open a saved workspace from its card. Save up to 16 workspaces with up to 10 targets each. Other ideas include **Study** with a notes app and course website, or **Design review** with a design tool and a project folder.

### What opens and what stays private

The model receives workspace names and example phrases with eligible messages. DeskBuddy keeps the actual targets on your computer. Avoid sensitive information in names and phrases. The model can select a saved workspace. It cannot supply new executable paths, command arguments or web addresses. A direct phrase can open automatically when you enabled that behavior. Other recognized matches ask for confirmation. Retried messages and attached test summaries cannot automatically launch a workspace.

Applications must already be installed. Select a macOS application bundle or Windows executable using the system picker. Codex needs its desktop URL handler registered. An app must support receiving a folder to open the project directly. Browser autoplay rules may require you to press **Play**. DeskBuddy opens the saved items and leaves existing windows alone. It does not restore exact window geometry, unsaved documents, tabs or playback position.

## Get started

This repository contains the source and runtime assets. A packaged desktop build does not need Blender, Node.js, a DeskBuddy account or an AI subscription for the local companion and timer.

### Run from source

Install Git, Node.js 22.24.0, pnpm 10.8.1 and Rust 1.100.1. Follow the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/) for your platform. On macOS use Xcode Command Line Tools. On Windows use the MSVC C++ toolchain, Windows SDK and WebView2.

```sh
git clone https://github.com/phil-on1407/OpenDeskBuddy.git
cd OpenDeskBuddy
pnpm --dir app install --frozen-lockfile
pnpm --dir app desktop
```

Look for the owl icon in the menu bar or system tray. Drag your buddy to move it, right-click for quick actions, or double-click to chat. The tray can open Workspaces, Settings, chat and the focus timer. It also lets you hide the buddy, reset its position, restore interaction or quit. Launching the app a second time reveals the existing instance.

### Connect an AI provider

1. Open **Settings → Integrations**, turn on **AI chat** and click **Apply**.
2. Select the provider that issued your key. A DeepSeek key and a model such as `deepseek-flash` belong under **DeepSeek**. If the app detects a mismatched model, use the provider switch in Settings and enter the correct key there.
3. Paste the key into **API key** and click **Save & load models**. DeskBuddy checks the model-list response before replacing an existing credential. If you already saved a key, click **Load models**.
4. Choose a model that supports text chat, click **Apply**, then **Open chat**. Use **Change** in chat to return to the provider settings.
5. Use **Forget key** for the selected provider to remove the local credential. Key changes take effect separately from draft settings. Canceling a draft does not undo a key save or deletion.

| Connection | Setup |
| --- | --- |
| OpenAI, DeepSeek, Anthropic Claude, Google Gemini | Choose the provider and use its API key. Claude uses the native Messages API. |
| OpenRouter, Groq, Mistral AI, xAI, Together AI, Fireworks AI | Select the corresponding preset and a compatible chat model. |
| Other OpenAI-compatible services | Enter an HTTPS base URL such as `https://example.com/v1`. The service needs a compatible models endpoint to verify a new key and streaming chat completions for replies. |
| Ollama | Run Ollama locally at `127.0.0.1:11434` and install a model. Local chat works without a key. Keyless connections cannot activate Workspaces. |

You may enter a model ID manually when it is absent from a list. Availability, supported model types and charges depend on your provider. A successful model-list request does not guarantee access to every model. Chat displays the active provider, model and destination. You can stop streaming, retry, clear the conversation and preview an optional test summary before attaching it. Responses support a safe Markdown subset. The composer supports Vietnamese IME composition, **Enter** to send and **Shift+Enter** for a new line.

## Meet the companions

![DeskBuddy gallery showing the complete roster](docs/qa/gallery-all.png)

| Buddy | Signature details |
| --- | --- |
| Golden Owl | Layered feathers, amber eyes and a teal satchel |
| Dragon | Curved wing membranes, horns and a curling tail |
| Mochi | Classic 3D, optional headphones during focus and a pixel skin |
| Orbit | Enamel shell, cyan visor and articulated antenna |
| Sprout | Folded leaves, flexible stem and daisies |
| Luna | Crescent moon, patterned wings and feathered antennae |
| Codex Fox | Cobalt hoodie, striped tail and a raised-paw wave |
| Codex Otter | Varsity jacket and a cloud badge |

Choose **Companion** to preview a buddy. **More buddies** reveals Fox and Otter. Select **Apply** to keep the change or **Cancel** to undo it. The gallery uses model renders. The desktop uses animated GLB meshes, with local fallback artwork for reduced motion or unavailable graphics.

Each buddy has 13 clips. The [motion sheet](docs/qa/poses.png) shows idle, blink, look, walk, jump, perch, drag, sleep, wake, success, error, focus and wave. See the [four-angle reference-free renders](docs/qa/turnarounds.jpg).

### Desktop controls and behavior

- Adjust size from 80 to 320 DIP, always-on-top behavior, launch at login and an optional solid background.
- Choose automatic pointer handling, click-through or interactive mode. Use **Restore interaction** in the tray if you can no longer click your buddy.
- Set a Quiet, Friendly or Playful personality. Configure animation, pointer gaze and quiet hours. Idle behavior includes blinking, short walks, sleep and wake.
- Optionally follow the active window. macOS may require Accessibility permission. When the target is unavailable or cannot be positioned safely, the buddy falls back to desktop placement.
- Switch between English and Vietnamese. The Settings interface supports light and dark appearances, keyboard navigation and compact layouts.

### Focus sessions

Use **Focus** in the tray or **Integrations** in Settings. Start with a 25-minute session and a 5-minute break or adjust the durations. Pause, resume, finish, stop or hide the timer. The deadline and paused state persist across restarts. Completion alerts are opt-in and respect quiet hours. OS notification preferences still apply.

### Developer events

The separate CLI wraps an explicitly chosen program, preserves its exit status and can parse fresh Vitest JSON reports. The desktop listener accepts bounded, same-user local events. Failures can trigger a reaction and a **Show failures** button. The listener is disabled by default. This preview exposes its status in Privacy. To use it, quit the app, back up `settings.json` and set `integrations.developer` to `true` in that file, then relaunch.

```sh
cargo build --manifest-path app/cli/Cargo.toml --locked
app/cli/target/debug/deskbuddy run -- cargo --version
node examples/dev-events/demo.mjs
```

The demo deliberately produces six passes and three failures and exits with status 1. The packaged helper is called `deskbuddy-cli`. See [developer events](docs/dev-events.md) for notification JSON, Windows transport and rate limits.

### Community buddies

Open **Integrations → Import local ZIP** to preview, install or remove a local pack. The SDK supports a restricted embedded GLB profile and PNG sprite sheets with smooth or pixelated rendering. Missing animations fall back to idle. Uninstalling the active community pack selects Owl. The SDK includes the Crystal GLB and Pebble sprite examples.

```sh
node packages/buddy-sdk/cli.mjs validate packages/buddy-sdk/template-glb
node packages/buddy-sdk/cli.mjs preview packages/buddy-sdk/template-glb crystal.html
node packages/buddy-sdk/cli.mjs pack packages/buddy-sdk/template-glb crystal.zip
```

Read [Create a buddy](docs/create-buddy.md) for format, animation, attribution and resource limits. The editable sources for the bundled characters are in [art/source](art/source).

## Privacy and security

AI is off by default. DeskBuddy stores preferences and workspaces locally. API keys use macOS Keychain or Windows Credential Manager. Never paste keys into a chat message, URL, workspace name or model ID. The app does not capture the screen or collect keystroke contents. Read [Privacy](PRIVACY.md) and [Security](SECURITY.md) before enabling integrations.

The settings directory is `~/Library/Application Support/dev.deskbuddy.app` on macOS and `%APPDATA%\dev.deskbuddy.app` on Windows. See [Troubleshooting](docs/troubleshooting.md) for permission, model and configuration recovery steps.

## Development and testing

The app combines Rust and Tauri 2 for native integration and storage, React and TypeScript for the interface, and Three.js for rendering. The character pipeline uses Blender and glTF.

```sh
pnpm --dir app typecheck
pnpm --dir app lint
pnpm --dir app test
pnpm --dir app verify:packs
pnpm --dir app test:packs
node --test packages/buddy-sdk/test.mjs
cargo test --manifest-path app/src-tauri/Cargo.toml --locked
cargo test --manifest-path app/cli/Cargo.toml --locked
pnpm --dir app build
```

For browser regression tests, install Playwright Chromium with `pnpm --dir app exec playwright install chromium`. Run `pnpm --dir app exec vite --port 1432` in one terminal. In another, run the following from the repository root.

```sh
node app/src/settings/workspace.qa.mjs
node app/src/settings/gallery.qa.mjs
node app/src/overlay/overlay.qa.mjs
node tools/poses.cjs
node tools/profile.cjs
```

The browser harnesses use local fixtures. They do not prove live provider access, native OS permissions or physical keyboard behavior. For the native debug smoke test on macOS, close DeskBuddy and run `DESKBUDDY_SMOKE=1 pnpm --dir app tauri dev --no-watch`. The smoke harness uses isolated preferences and exits automatically.

### Build local installers

Run `node scripts/bundle.mjs` on a native macOS or Windows MSVC builder. On Apple Silicon, install the Intel Rust target first and use `node scripts/bundle.mjs --intel` for an Intel build. Find the installer and SHA-256 manifest in `release/0.4.0/<target>/`. These are unsigned development builds. See [packaging](docs/release.md) for production checks.

Mac validation uses an Apple Silicon machine, with Rosetta for Intel launch checks. Windows GNU cross-checks do not establish native MSVC, WebView2 or NSIS behavior. Live AI accounts, notifications, mixed-DPI displays and OS-specific input methods need separate validation.

## Contributing and licensing

See [Contributing](CONTRIBUTING.md) and [Third-party notices](THIRD_PARTY_NOTICES.md). Code and artwork licensing are pending owner review. No redistribution license is granted by this preview.
