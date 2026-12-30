# Changelog

All notable changes to Memiro AI. Versions follow [Semantic Versioning](https://semver.org/);
installers for every version are on [GitHub Releases](https://github.com/bglglzd/Memiro/releases).

## [0.17.1] — 2026-12-31

### Added
- **Linux, Wayland: the keyboard shortcut works.** In the Memiro window it starts and stops recording right away. To use it from other windows, turn on «Работать из других окон» in Settings → «Запись»: the system asks for permission once, and the shortcut can then be changed in the system settings. If the system or a sandbox does not allow it, the settings say why.

### Fixed
- **Linux: the tray icon is shown when Memiro runs in a sandbox.** The icon file was written to a folder that the desktop could not see, so GNOME showed «…» and logged «Failed to recognize image format».

## [0.17.0] — 2026-12-30

### Added
- **TinyASR by Telegram as a third local recognition engine.** Choose it in Settings → «Распознавание». It recognizes Russian and English with punctuation, needs no graphics card, and its model is a 35 MB download that is checked before use and then works without the internet. Parakeet stays the default: it is clearly better at quiet speech far from the microphone.
- License texts of TinyASR and Silero VAD are installed with the app (`THIRD_PARTY_NOTICES.txt`).

### Fixed
- **A deleted meeting stays deleted.** A transcription or report that finished after the meeting had been deleted re-created its folder and left the text on disk. Saving no longer creates meeting folders. A recording or import that fails to start no longer leaves an empty folder either.
- **A new transcription no longer keeps the old summary.** Reports made from the previous text are removed from the meeting (a copy stays in its folder as `*.prev.md` until the meeting is deleted), and a report that was still being prepared is not saved.
- **Linux: the app no longer promises what does not work.** The auto-record switch is hidden (call detection exists only on Windows), and in a Wayland session the settings say that the keyboard shortcut does not work from other windows.

### Security
- Updated the D-Bus libraries used on Linux: zbus to 5.19.2 and 6.11.0, zvariant to 5.15.2 (RUSTSEC-2026-0740, RUSTSEC-2026-0741).

## [0.16.4] — 2026-12-29

### Fixed
- **Parakeet can be downloaded and used again on a new installation.** The publisher repackaged the model on 25 December 2026 and moved the encoder weights to a separate file, which Memiro did not unpack, so transcription failed with «External data path validation failed». Memiro now takes the weights file too; models downloaded earlier keep working and are not downloaded again.

### Security
- Updated the Linux D-Bus library `zbus` to 5.19.1 and 6.9.0 (RUSTSEC-2026-0724: one malformed message could cut a program off from D-Bus).

## [0.16.3] — 2026-12-18

### Fixed
- **A slow or silent AI server no longer leaves the meeting without a title and summary and without an error.** Memiro now waits up to 10 minutes for each AI answer; after that the meeting shows «сервер ИИ не ответил за 10 мин» instead of waiting forever (if the meeting was closed, the error is shown when it is opened). Naming and the summary after transcription also no longer wait for the meeting list to refresh.
- **The steps of AI after transcription are written to the app log** (start, title, summary, or why they were skipped — meeting id only, never its text), so a meeting left without an automatic title can be traced in «Копировать лог».

## [0.16.2] — 2026-12-16

### Fixed
- **The other side's voice no longer disappears from a call recorded on speakers.** When your speakers were loud enough for the microphone to pick up the other side, Memiro could take the other side's phrases for an echo and drop them — the transcript then had only your voice, and the meeting was treated as an in-person one. Your track and the computer-sound track now start at exactly the same moment (and stay together after a pause), and the echo filter never removes the clear original from the call track. Calls recorded before the update are fixed too: transcribe the meeting again (⋯ → «Расшифровать заново»).

## [0.16.1] — 2026-12-15

### Changed
- **New app icon** in the style of the new interface: a dark tile with the conversation waveform — your voice up in blue, the other side down in orange, as in the player. The same mark is on the taskbar and Dock, in the tray and menu bar, in the installer and inside the app (start screen, «О приложении»). Small sizes use a simpler, bolder waveform so it stays readable at 16–32 px.

## [0.16.0] — 2026-12-12

### Changed
- **New look, the same on Windows, macOS and Linux.** Calm grouped lists, thin line icons instead of emoji, no gradients; light and dark themes, or follow the system. Inter is bundled; macOS keeps its system font and translucent sidebar.
- **A meeting is one screen.** Title, player and three tabs: «Итоги», «Стенограмма», «Голоса». Everything else — download, meeting folder, cutting audio, AI correction, language, transcribing again — is in the «⋯» menu. With AI connected a meeting opens on its summary, otherwise on the transcript.
- **The player shows the conversation**: your voice goes up, the other side goes down, each person in their own colour — the same colour as in the transcript and on «Голоса».
- **The transcript reads like a chat**: your phrases on the right, the others on the left under their names. Correcting, changing the speaker and adding a missed phrase appear next to the phrase.
- **The meeting list** is grouped by date and shows the time, length and first line of the note (or the topic).
- **Settings are a page with four sections** and are saved as you change them.
- **A note to yourself** starts with its own button next to «Начать запись»; the next meeting is no longer recorded as a note by mistake.

### Added
- Meeting actions from the meeting itself: move to a folder, delete, rename with participants and topic.
- A dedicated recording screen: large timer, both levels, pause and stop. Pause and stop are also in the sidebar, so they stay at hand while settings are open.

## [0.15.0] — 2026-12-11

### Added
- **The whole conversation in one file.** Every recorded meeting now has a combined track — you and the other side together, levels matched, no clipping (`merged.wav` in the meeting folder). The player plays it, and «⬇ Весь разговор» saves it; your and the other side's tracks can still be downloaded separately.
- **Open the meeting folder** («📂 Папка»): your track, the other side's track, the whole conversation and the transcript in one place.
- **Transcription starts by itself** when a recording stops (button, hotkey, tray or auto-stop), followed by the AI title and summary when AI is connected. Switch: Settings → Recording.
- **Tidy up old recordings.** When older meetings have no transcript or still have the default title, a note above the list offers «Расшифровать и назвать»: they are transcribed one by one and named by content. Titles you set yourself are never changed.
- **English meetings.** Each meeting is recognised in one language — Russian (default) or English, chosen next to «Расшифровать».
- **Recording on Ubuntu** through PipeWire (microphone + system sound).

### Changed
- **Much faster recognition.** Long silences (your track while the other side talks, pauses) are skipped before recognition, and the Ubuntu build uses the graphics card (Vulkan) and includes voice separation and Parakeet.
- Windows CI adds an installed-app import, local transcription and four-format export acceptance harness with synthetic audio. Documentation matches the current Russian-only recognition and the optional audio-upload boundary of server recognition.

### Fixed
- **Transcription no longer fails when voice separation cannot run** (for example, its models cannot be downloaded without network): the text is kept with «Я»/«Собеседник», a notice says so, and voices can be separated later by transcribing again.
- **«📂 Папка» on Linux** opens the folder through the desktop file manager's D-Bus interface, so it also works in sandboxed setups where xdg-open is blocked; a file manager that does not answer within 3 s no longer freezes the window.
- Player and other interface errors are now written to the diagnostics log file, so they survive a restart and appear in «Копировать лог». AI server replies are not written there (only the HTTP code), and personal paths, keys and e-mails are removed.
- ▶ pressed while a recording is still loading waits for both tracks (you and the other side), a Pause during loading is not undone, and ▶ no longer hangs on «Загружаю запись…» when the recording could not be loaded.
- **No sound when playing a recording on Ubuntu.** The Linux web view cannot stream audio from the app's internal file links; recordings are now loaded for playback directly.
- Recording stop waits for both capture workers even after a worker panic. Available tracks are saved with capture warnings retained, and startup recovery preserves finished audio when a database insert or track rename was interrupted.
- Recording controls refresh after failed actions and show errors. A failed resume preserves the paused recording; a manual stop suppresses automatic restart until the call detector observes the call end. Automatic start cannot toggle an already-started manual recording off.
- Automatic stop rechecks the recording ID before stopping or discarding a clip. WAV assembly writes a temporary file before promoting the completed track; recovery preserves final audio instead of rebuilding it from leftover suffix parts.
- Recovery rebuilds empty legacy finals from usable source parts, keeps uncertain source bytes for inspection, and retains audio shorter than a whole second. Only verified empty WAV-only folders are removed automatically.
- Startup recovery preserves Audio Editor cuts, including a deliberately emptied track, when legacy capture parts remain. Original audio and the option to undo the edit stay available.
- Rework the optional meeting-correction proposal: literal whole-word replacements cover the transcript, all six current report kinds and saved legacy briefs. Rules also apply to newly generated text; concurrent per-meeting writes are serialized and partial write errors remain visible.
- Concurrent transcript edits merge only changed draft fields into current saved text; conflicting transcript/report saves keep the draft and report an error. Queued dictionary updates retain current rules, and the optional AI correction pass reapplies those rules.

## [0.14.1] — 2026-10-16

### Changed
- **Russian only.** Recognition is always in Russian: English phrases no longer appear in place of Russian speech. Phrases the engine still returned in Latin script are re-recognised in Russian right away, during transcription. The «Main language» and «Conversation languages» choices are replaced by a fixed «Russian»; terms (Jira, Zoom) are still written in Latin — add them to the vocabulary.
- **The transcript stays as recognised.** Background refining of hard places after transcription no longer runs, and AI correction is off by default (also for those who had it on in 0.14.0). «✨» on the transcript still runs AI correction by hand; the switch in Settings → AI turns it back on.

## [0.14.0] — 2026-10-07

### Added
- **Merge recordings into one conversation.** When a recording was stopped and continued, press «Merge recordings» above the list and click the parts in order — they are numbered 1, 2, 3… (or switch to «By time» to glue them oldest first). Memiro creates a new meeting from the parts (tracks stay aligned, a short pause between parts); if every part was transcribed, the transcripts are joined too — no need to transcribe again. The original recordings stay in the list.
- **AI correction of the transcript** (when AI is connected): after transcription and background refining, the AI fixes misheard words («над дубитом» → «на дубе том»), terms and punctuation by the meaning of the conversation. Only text is sent; every phrase stays in its place with its time and speaker; rewrites, translations and changes to phrases you edited are rejected. «✨» on the transcript runs it by hand, «Undo» returns the previous text. Switch: Settings → AI → «AI transcript correction».
- **Recognition on your AI server** (optional): Settings → Recognition → «Where to recognise» → «On the AI server». Audio is sent to your server (OpenAI and compatible, /audio/transcriptions; model whisper-1 by default, «Check server» button) in up to 10-minute parts; voice separation stays on the computer. By default recognition stays on this computer.
- **Folders in the meeting list.** Create a folder with the button above the list, then drag meetings into it or use «⋯ → To folder…». Folders collapse, can be renamed and deleted (meetings from a deleted folder stay in the list). Search shows only folders with matching meetings.

## [0.13.8] — 2026-10-04

### Fixed
- **Russian phrases no longer turn into English after refining difficult parts.** When the language was not fixed (automatic detection, or the background refining of noisy parts), Whisper fell back to English by default — and with English set it does not transcribe Russian speech, it *translates* it. The language is now always either chosen or explicitly auto-detected, and refining never changes the language of an already recognised phrase. Re-transcribe an affected meeting (↻) to replace such phrases; your own edits are kept.

### Added
- **Conversation languages** (Settings → Recognition): tick Russian, English or both. Recognition stays within the ticked languages — with only Russian ticked a phrase can never come out in English; with both, Whisper chooses only between them. Separate terms (Jira, Zoom) are written in Latin letters as before.

## [0.13.7] — 2026-10-02

### Fixed
- **Echo in messenger calls is no longer a «second interlocutor».** When the other side's echo cancellation fails, your own voice comes back in the call audio a moment later — it was transcribed as another person. Such repeats of your phrases are now recognised and removed from the call side.
- **The other person's voice from your speakers no longer appears as «Me».** When a call plays through speakers, the microphone picks it up; Memiro now finds this copy (by comparing the microphone with the call audio) and suppresses it before transcription — your own words stay. With headphones nothing changes.
- Near-verbatim repeats of a phrase within a second or two in the same track (an echo from a phone on speaker) are dropped. The log notes how many echo phrases were removed.

## [0.13.6] — 2026-10-02

### Added
- **Add a missed phrase anywhere.** «＋» next to every phrase adds an empty bubble right after it, and «＋ Реплика» in the player adds one at the current moment (playback pauses) — for speech you hear in the recording but don't see in the transcript, even when people talk over each other and there is no pause. Pick who is speaking (any voice or «New voice»), type the text, save.
- **Your phrases are kept.** Added and corrected phrases are marked («added by you», «corrected»); re-transcribing the meeting and background refining no longer overwrite them and don't duplicate them.
- **Memiro learns from your corrections.** When you fix a misheard term or name («жира» → «Jira», «петрова» → «Петрова») or add a phrase with names and terms, Memiro remembers them and uses them in the next transcriptions. Everything learned is listed in Settings → Recognition → «Learned from your corrections» and can be edited. Ordinary word fixes stay local to their meeting.
- **Why was it missed?** Under a phrase you added, Memiro shows the reason found in the audio: near-silence in the track, people talking at once, a quiet voice, heavy noise, or clear sound with unfamiliar words. The reasons (without the text) are written to the log — «Copy log» helps improve recognition.

## [0.13.5] — 2026-10-02

### Added
- **Edit any phrase right in the transcript.** Hover a phrase → ✎ → fix the text in place (Ctrl/⌘+Enter saves, Esc cancels; an empty text removes the phrase). No need to switch the whole transcript into edit mode.
- **Gaps are visible and fixable.** Where the recording has speech-length silence in the transcript (3 s or more), a «Gap a–b» line appears with «▶ Listen», «↻ Recognize» (re-recognizes just that part with noise reduction and, if needed, Whisper) and «＋ Add» (type a missed phrase yourself).
- **Playback speed 1× / 1.5× / 2×** in the meeting player (remembered between meetings).
- **The player stays on screen** while you scroll and edit the transcript — pause or rewind without scrolling back up. While you edit a phrase, playback no longer scrolls the transcript away from it.

### Fixed
- Background refining never overwrites a phrase whose text you edited, even if its timing is unchanged.

## [0.13.4] — 2026-10-02

### Changed
- **The transcript is ready right after the first pass; difficult parts are refined in the background.** Noisy, overlapping or wrong-language parts are no longer processed while you wait (that froze progress at 45 % and loaded the computer). They are refined afterwards, one by one, and each improved part appears in the transcript as soon as it is ready — «Refining difficult parts N of M · Stop». Stopped refining can be resumed later («Continue»). Phrases you already edited are never overwritten.
- Background refining is gentler: a faster Whisper mode (greedy decoding, no extra language-detection pass when the language is set), at most half of the CPU cores, and short pauses between parts.

## [0.13.3] — 2026-10-02

### Fixed
- **Long noisy recordings no longer «hang» at 45 % and overheat the computer.** The second pass sent almost every window of a long noisy recording to Whisper — hours of full CPU/GPU load with a frozen progress bar. Now the worst windows go first, Whisper is limited per track (a quarter of the windows and about half of the recording's duration), the rest is refined by the fast engine on noise-reduced audio, and progress shows «Refining difficult parts N of M».

## [0.13.2] — 2026-10-02

### Added
- **Change the speaker of any phrase right in the transcript.** Click the name above a phrase → pick another voice, or «New voice» if the voice separation merged two people. Optionally apply to the following phrases of the same voice in a row. Saved immediately — no edit mode needed.

## [0.13.1] — 2026-10-02

### Fixed
- **In-person meetings recorded with the microphone are split by voice.** When the call track is (almost) silent and all voices are in the microphone, Memiro now separates the voices in the microphone track — before, everything was attributed to «Me» and choosing the number of voices had no effect. The voice count of such a meeting means all people in the room. Re-transcribe an existing meeting to apply.
- **Heavy steady noise:** the second pass did not start when speech barely rose above a loud steady background (the window looked «silent»); such windows are now always re-recognised.
- **Crackle and clicks** are removed before noise reduction in the second pass.

## [0.13.0] — 2026-10-02

### Added
- **Second pass for noisy recordings** (automatic): windows where recognition was unsure, noisy (street, wind, music) or where speech is audible but almost nothing was recognised (shouting, people talking over each other) are recognised again — on noise-reduced audio, and with Whisper if that is still not enough. The better result is kept, based on the model's own confidence. Everything stays local.
- **Language control:** pick the main language of speech from a list. If a fragment comes out in the wrong script (Latin letters instead of Russian), Memiro re-checks it by ear with Whisper: the main language wins, but an English phrase that is really spoken stays English.
- **Vocabulary** for terms, names and commands (Settings → Recognition): Memiro writes them the way you do («джира» → Jira) and hints them to Whisper. Popular services (Jira, Slack, GitHub, Figma, Kubernetes…) are built in. Stored only on this device.
- **Profanity policy** (Settings → Recognition): hide as «[нецензурно]» (default, as in official transcripts) or keep verbatim (legal and journalistic transcription). The recording itself is stored verbatim, so the policy applies to display, copy, export and AI text and can be changed at any time.
- Update notes now show only what concerns your platform (macOS or Windows).

### Changed
- AI preset cards are laid out in even rows (6 / 3×2 / 2×3) without empty slots.
- The settings button in the sidebar is now a gear icon (the label shows on hover).

### Fixed
- macOS: system audio could be recorded at the wrong speed when the output device changed its sample rate (AirPods switching to call mode) — speech was then recognised as gibberish, often «in English». The rate now follows the device during recording, and headset microphone input is no longer mixed into the system track.

## [0.12.0] — 2026-10-02

### Changed
- **Fewer permission prompts on macOS.**
  - Voices of the other side are captured with Core Audio on macOS 14.2+: macOS asks only for «System Audio Recording Only» — no screen access, no app restart, no monthly reminder on macOS 15. macOS 13–14.1 keep the previous method.
  - **Mac setup** on first launch: microphone and system audio, one click each, with live status — prompts no longer pop up in the middle of a call. Also in Settings → Recording.
  - Notifications are off by default on Mac (no prompt); a switch in Settings → Recording turns them on.
  - Permissions survive updates once the free signing certificate is configured for releases (a stable signature instead of a per-build one).
- **Cleaner sound for recognition on Mac:** microphone and system audio are resampled to 16 kHz with an anti-aliasing filter (windowed sinc) instead of linear interpolation, so high-frequency noise no longer folds into the speech band. Recognition stays fully local with the same models and speed.

## [0.11.0] — 2026-10-01

### Added
- **Report a bug** on Windows and macOS: describe the problem, choose how much it gets in the way and how often, and send — Memiro opens a ready-to-submit GitHub issue with the version, the system and a diagnostic log (personal data removed: API keys, tokens, e-mails, user names in paths; no meeting text). Copy or save the report as a file if you have no GitHub account. «My reports» keeps the history. Available from the sidebar (🐞), Settings → Errors and diagnostics, the tray menu, Help → Report a bug on macOS, and from error messages (pre-filled).
- Bug reports are triaged and fixed on a weekly schedule; fixes ship as regular updates.

### Fixed
- macOS: primary buttons (Save, Ask, Save file…) were invisible — white text on a white background in the light theme and dark-on-dark in the dark theme.
- macOS: the sidebar took the system's light/dark material instead of the app theme, so in the dark theme it looked grey and different from the rest of the window. The window now follows the app theme, and the sidebar uses the Memiro navy/light tint.
- Notifications no longer cover dialog buttons (they now sit under open dialogs).
- Dark theme: better contrast on the selected «Auto» voice-count button.
- Windows: the title bar follows the app's light/dark theme.

## [0.10.0] — 2026-09-26

### Changed
- **New name — Memiro AI** «память ваших встреч»: in the app, window, menus, notifications, installers and documentation; the listening mark, colors and design stay.
- Updating keeps everything: meetings, transcripts, reports, settings, voice names and downloaded models live in the same data folder.
- Windows: the installer removes the app installed under the previous name (files, shortcuts, the «Apps» entry), so there are no duplicates; the MSI upgrades a previous MSI install.
- Installers are now named `Memiro.AI_x.y.z_…`.

## [0.9.0] — 2026-09-26

### Added
- **Memiro for macOS** — Apple Silicon and Intel Macs (macOS 13 Ventura or newer), `.dmg` in every release and in-app updates like on Windows.
  - Two-track recording: your microphone through CoreAudio and the other side through ScreenCaptureKit (only sound, Memiro's own audio excluded). Without the «Screen & System Audio Recording» permission Memiro records the microphone and says so; Settings → Recording shows the status and opens the right System Settings page.
  - Native look following Apple's Human Interface Guidelines while staying recognizable: translucent sidebar with window vibrancy, traffic lights in the sidebar, SF system font, compact 13 pt controls, macOS-style lists, sheets and focus rings; the Memiro mark, gradients and speaker colors stay.
  - macOS menu bar: About, Settings ⌘,, Check for updates, Record, Note · just me, Import ⌘O, Edit (copy/paste), Search ⌘F, Light/dark ⌘⇧L, Window. Monochrome menu-bar icon.
  - Global hotkey ⌘⇧R; shortcuts shown with Mac symbols (⌘ ⇧ ⌥ ⌃).
  - Speech recognition and voices work as on Windows: Parakeet and speaker separation on ONNX Runtime (bundled), Whisper with Metal on Apple Silicon.

### Changed
- Auto-recording of calls is shown only on Windows (the call detector is Windows-specific).

### Fixed
- The web icon (`auris.svg`) was not valid SVG.

## [0.8.2] — 2026-09-26

### Added
- **Follows your AI server's model.** Memiro asks the server which models it serves (`GET /models`) on launch and every 6 hours; when you roll out a new model and the old name disappears, it switches to the current one automatically and tells you. As a safety net, if the server answers “model not found” during a request, Memiro picks the current model and retries. Leave the model field empty to always use what the server serves.
- **Check connection** in Settings → Artificial intelligence: server status, latency and the list of models to pick from; «Follow the server model» switch.
- **Meeting menu «⋯»** in the list: rename, notes and details, delete.
- **Meeting notes** — free-form notes per meeting, editable in the meeting and from the menu; the first line is shown in the list and search covers notes.

### Changed
- «Note · just me» and «Import recording» are now uniform sidebar buttons with icons (a person and a download arrow).
- The AI badge shows the model in use.
- Reasoning blocks (`<think>…</think>`) of reasoning models are removed from AI answers.

### Fixed
- Dialogs opened from the meeting list (delete confirmation, edit) are centered on the window instead of being clipped to the sidebar.

## [0.8.1] — 2026-09-25

### Added
- **AI agent brief** («Инструкция для ИИ») — a new AI preset that turns the conversation into a ready-to-paste prompt for Claude, Cursor, ChatGPT and other agents: task, context, requirements, constraints, exact details, acceptance criteria and open questions. Copied with Markdown intact.
- Release notes are shown in the in-app update dialog.

### Changed
- **Compact interface.** Everything fits on screen right after launch: the window opens centered at 1120×720 (minimum 720×520); denser sidebar, cards and buttons; transcript and voice actions are icon buttons with tooltips; audio tools live in the player row; theme and settings share one row.
- **New app icon** built from the app's mark — a dark tile with the blue-teal ear (installer, taskbar, tray, favicon).
- Settings: the auto-record section is collapsed while auto-record is off; the sticky footer no longer lets content show through.

### Fixed
- Wide tables in AI reports no longer overflow their card.

## [0.8.0] — 2026-09-25

### Added
- **NVIDIA Parakeet TDT 0.6B v3** speech recognition (ONNX Runtime) — the new default engine: accurate Russian with punctuation, 25 European languages, ~10× faster than real time on a CPU, no hallucinations on silence. Whisper is used automatically for other languages.
- **Voices panel**: talk-time share, voice sample playback, names, merge two voices, and change the number of voices instantly without re-transcribing.
- **Model manager** in Settings: status of every model, download in advance, delete unused ones.
- **AI presets without overlap**: Meeting summary, Tasks, Conversation review, Clean text, Follow-up e-mail. Speaker names are passed to the model. After transcription the AI sets the title and prepares the summary automatically (configurable).
- **Export dialog**: Word (.docx), Markdown, plain text and SRT subtitles — transcript plus selected AI reports in one document.
- **Updates with consent**: Memiro checks on launch and every 6 hours, shows what's new and installs + restarts only after you agree (never during a recording).

### Changed
- **Speaker separation rebuilt** on pyannote segmentation-3.0 + WeSpeaker ResNet34 (ONNX Runtime) with a new clustering algorithm; the speaker count is detected automatically, including group calls. About 25× faster than before.
- Whisper: large-v3-turbo is the default Whisper model; beam search; audio is split at pauses instead of mid-word.
- The old «Brief» and «Digest» reports are replaced by «Meeting summary» (saved ones are still shown and exported).

### Fixed
- «Downloading model» no longer appears on every transcription — models download exactly once.
- The previous diarization engine found no speech on some recordings, which produced a wrong number of speakers.

## [0.7.1] — 2026-08-18
### Fixed
- Audio editor: tracks are released before rewriting on Windows, zoom keeps the selection in view, Space no longer hijacks focused buttons, edit errors stay visible.

## [0.7.0] — 2026-08
### Added
- **Audio editor**: loudness timeline per track, cut ranges, “keep only this”, zoom, preview with cuts skipped, precise boundaries; applies to all tracks and shifts the transcript; one-click revert to the original.

## [0.6.3]
### Fixed
- More resilient system-audio (loopback) capture; live level meters while recording.

## [0.6.2]
### Fixed
- Centered play/pause icon in the player.

## [0.6.1]
### Added
- Edit transcripts (text, speaker, delete lines) and AI reports after generation.

## [0.6.0]
### Added
- Pause/resume with seamless segment merge and crash recovery.
- Auto-record debounce (ignores notification sounds, drops very short recordings).
- Solo mode — a note with a single voice.
- Copy as plain text.

## [0.5.x]
- Configurable global hotkey and auto-recording of calls; system-audio capture via polling; recorded tracks normalized before transcription; capture diagnostics; version shown in Settings; app binary renamed to `Memiro.exe`.

## [0.4.0]
- New name, logo and design system.

## [0.3.x]
- Liquid-glass redesign with light and dark themes and a responsive layout; drag-and-drop import; Ogg/Opus voice messages; stenogram export; AI brief, analysis and literary text.

## Earlier
- Two-track recording (microphone + system audio), local Whisper transcription, meeting library, import of external recordings, speaker diarization, AI summaries and questions via an OpenAI-compatible endpoint.

[0.12.0]: https://github.com/bglglzd/Memiro/releases/tag/v0.12.0
[0.11.0]: https://github.com/bglglzd/Memiro/releases/tag/v0.11.0
[0.10.0]: https://github.com/bglglzd/Memiro/releases/tag/v0.10.0
[0.9.0]: https://github.com/bglglzd/Memiro/releases/tag/v0.9.0
[0.8.2]: https://github.com/bglglzd/Memiro/releases/tag/v0.8.2
[0.8.1]: https://github.com/bglglzd/Memiro/releases/tag/v0.8.1
[0.8.0]: https://github.com/bglglzd/Memiro/releases/tag/v0.8.0
[0.7.1]: https://github.com/bglglzd/Memiro/releases/tag/v0.7.1
