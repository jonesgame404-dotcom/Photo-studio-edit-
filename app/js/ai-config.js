/* PHOTO ART STUDIO — AI Studio defaults.
   Values here seed the AI Studio panel (Window › AI Studio / AI › Settings & API key…) the first
   time the app runs on a device; anything the user later types in the panel wins and is kept in
   local storage. Leave `key` empty to ship without a built-in key.
   `provider: 'custom'` = any OpenAI-compatible endpoint (/v1/chat/completions, /v1/images/…);
   set `endpoint` to its base URL, e.g. 'https://my-proxy.example.com/v1'. */
window.PAS_AI_DEFAULTS = {
  provider: 'custom',
  key: '',
  endpoint: '',
  model: '',
  imageModel: '',
  consent: false
};
