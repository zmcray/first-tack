# Live Tutor Adapter Pattern

- **Secrets stay server-side.** A live tutor in a Vite app should call a
  serverless function; never ship provider keys in `VITE_*` variables or
  localStorage.
- **Keep the tutor contract narrow.** The API accepts `TutorContext` and returns
  `TutorMove`; provider payloads, model choices, and prompt shaping stay behind
  the serverless boundary.
- **Fallback is part of the feature.** The live adapter wraps with the scripted
  tutor so missing env, provider outages, malformed responses, and timeouts do
  not block the lesson flow.
