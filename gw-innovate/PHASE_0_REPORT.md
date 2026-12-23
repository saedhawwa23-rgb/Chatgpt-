# GW INNOVATE Phase-0 report

## Base and branch

- Repository: `saedhawwa23-rgb/Chatgpt-`
- Base branch: `main`
- Base SHA: `395221a17597e1b0d650278c0444c9f2e3467d77`
- Working branch: `feature/telegram-messaging-incubation`
- Working tree was clean before implementation.
- No merge, deployment, or live Supabase migration was performed.

## Stack verification

| Area | Verified baseline | Result |
|---|---|---|
| Android | Expo SDK `58.1.1`, React Native `0.88.1`, React `19.3.0` | Compatible with approved chat package 7.x |
| Android architecture | Expo-managed project; no committed native directories before prebuild | `npx expo prebuild --no-install` passed; generated native directories are ignored and were not retained in the diff |
| Android/Web | Android uses Expo React Native; Web is plain React/Vite, not `react-native-web` | Web messaging remains a compatible React implementation against the same APIs |
| Android package | `@kesha-antonov/react-native-chat@7.5.2`, MIT | Pinned and installed |
| Package peers | `react-native-reanimated@4.7.1`, `react-native-gesture-handler@3.3.0`, `react-native-safe-area-context@5.11.1`, `react-native-keyboard-controller@1.22.7` | Installed with Expo-managed resolution |
| Audio/video/AI | No audio/video peer integration; package streaming APIs not used | Voice and AI streaming remain disabled/unimplemented |
| Attachment pipeline | Existing server validation, hashing, ownership checks, and 10 MiB limit | Reused; no client bypass added |

The approved package metadata identifies version 7.5.2 as MIT licensed and compatible with React Native 0.82 or newer and React 19 or newer. Its optional audio, video, and streaming surfaces are explicitly disabled in the Android integration.

## Role identifier gate

The repository database migrations define these exact role codes:

`student`, `teacher`, `first_dean`, `second_leader`, `third_dean`, `finance`, `procurement`.

Negative-access tests use these database identifiers. Human-readable labels are not used as role values. Live institutional role verification is `UNVERIFIED` because no live Supabase query or institutional account test was performed in this session.

## Existing implementation found

The base branch already contained:

- Record-backed conversations and messages.
- Participant checks in the backend route layer.
- Idempotent message writes.
- Conversation attachments routed through the existing attachment service.
- Supabase Realtime projection migrations `021_messages_realtime.sql` and `022_messaging_persistence.sql`.
- Android and Web messaging surfaces.
- Persistent in-app notifications elsewhere in the platform.
- Systems 7, 8, and 12 workflows with backend tests.
- English and Amharic dictionaries and 15-system navigation.

The Web stack is plain React/Vite. The existing Web messaging surface was retained and continues using the same authenticated backend APIs.

## Implemented gaps in this branch

1. Replaced the superseded `react-native-gifted-chat` dependency with pinned `@kesha-antonov/react-native-chat@7.5.2`.
2. Added the required Expo-compatible peer dependencies without upgrading Expo, React Native, or React.
3. Adapted Android messaging to the approved `Chat` component while disabling attachment-menu, audio-recording, video-recording, and streaming UI surfaces. Existing attachment upload controls remain server-backed through `AttachmentPanel`.
4. Added Inbox metadata for unread counts, last-message preview, and last-message timestamp.
5. Corrected read-receipt calculation so a participant is shown as having read only messages sent no later than that participant’s persisted read timestamp.
6. Added persisted in-app `message-received` notifications for other conversation participants.
7. Added `db/023_messages_rls_participant_access.sql`, which enables RLS on `gw_messages`, revokes client grants, and permits reads only when the JWT subject is a recorded conversation participant. The migration also preserves the Realtime publication configuration.
8. Added backend and Android contract coverage for the new behavior and the exact role-code negative-access path.

## Evidence and status

| Check | Status |
|---|---|
| Backend unit tests | Complete (tested): 104 tests passed |
| Android contract and Jest tests | Complete (tested): 27 contract tests and 2 Jest tests passed |
| Android TypeScript check | Complete (tested) |
| Expo prebuild compatibility gate | Complete (tested) |
| Web typecheck and production build | Complete (tested) |
| Web contract tests | Complete (tested): 8 tests passed |
| Live Supabase migration | Not started; approval required |
| Live Realtime participant subscription | UNVERIFIED; requires configured Supabase Realtime and institutional JWT subject mapping |
| Android APK/CI artifact | Not started in this session |
| Real-device Android verification | Not verified |
| External email/SMS/push delivery | UNVERIFIED |
| Industry-partner messaging | Fail-closed pending institutional confirmation |
| Full 8-scenario live acceptance run | Partial; local automated coverage is present, but live account, live database, CI-link, screenshot, and real-device evidence are not available |

## Licensing and references

No reference repository code was copied or installed. No AI dependency or AI workflow was introduced. The approved chat package is MIT licensed; its license remains in the package installation metadata. No `incubator-crm` code was adapted, so no additional MIT attribution file was required.
