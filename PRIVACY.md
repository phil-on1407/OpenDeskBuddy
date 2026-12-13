# Privacy

DeskBuddy stores preferences, a backup, local packs, timer state and a bounded operational log on this computer. Malformed settings are retained for recovery. Chat history stays in webview memory until cleared, the active provider or model changes, or the app exits. Hiding the chat does not clear history. No account, screen capture, clipboard reader or keystroke recording is used.

The overlay checks pointer position and drag-button state for click-through. It also reads aggregate time since the last OS input to enter sleep after five minutes. No input contents are collected. Optional focus completion alerts are disabled by default and suppressed in quiet hours. Optional follow mode checks foreground geometry. macOS may need Accessibility for that mode. Turn follow off in Behavior. The app does not request screen recording.

Developer events are off by default. A per-user IPC listener accepts bounded test summaries when enabled. Avoid sensitive test names. The CLI executes only programs the user runs via its explicit wrapper. Provider responses cannot launch commands.

AI is off by default. With AI enabled, selecting Ollama sends each submitted message to 127.0.0.1 port 11434. Remote chat sends it to your chosen HTTPS API. A brief instruction includes the character ID. An optional summary is shown before sending. No prior messages or project files are automatically attached. Remote providers may keep messages under their own policies. Saved API keys use Keychain or Windows Credential Manager and are scoped to the API base URL. The selected provider, API base and model ID are saved in preferences. Keep keys out of those fields. Use Forget key in Settings → Integrations with the same provider and base URL before uninstalling. Canceling draft settings does not undo a key save or removal.

Save & load models sends the proposed key to the selected provider for model discovery. DeskBuddy checks the response before storing the key. An existing key is retained when verification fails. Load models reuses the matching saved key. Model discovery never includes chat messages or test results. The chat window directs you to setup when disabled or unconfigured. It clears in-memory conversation state when the provider or model changes.


## Workspaces

DeskBuddy stores saved names, example phrases, local app paths, project folders, web addresses and auto-open preferences in workspaces.json under the app configuration directory. Names and example phrases are sent to the selected keyed provider with eligible chat messages so it can choose a workspace. Saved targets are kept local. Anything you type yourself is sent as message content. Do not put sensitive details in a workspace name or phrase.

An automatic launch requires the saved auto-open option and a matching direct request. Otherwise you can review the proposed workspace before opening it. Retry and summary attachment messages cannot trigger a launch. The system opens web links in your default browser, and those sites receive a normal browser visit. Opening a project in an app is subject to that app's own privacy policy. Deleting a workspace removes the definition, leaving apps, folders and files untouched.
