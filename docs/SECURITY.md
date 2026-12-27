# Prototype data boundary

This static frontend has no trusted server or real authentication. Role-specific UI and local transition checks organize the scenario; anyone using the browser can inspect all stored data. Use synthetic data only.

No API keys, credentials, real CVs or private material belong in frontend source, JSON, localStorage or exports. Exports include private-in-the-UI source/recruiter notes.

Voice follow-up recordings are stored as blobs in the browser's IndexedDB, outside localStorage and never in exports; any role using the same browser can play them, and they are deleted when the recruitment closes or the scenario is reset. Speech recognition is done by the browser: Chrome may send audio to its vendor's service, so only synthetic speech belongs in the prototype. A real question or transcription model needs a server that holds its key; no key belongs in the frontend.

Render imported text through React text nodes, validate imports with shared Zod schemas, reject unsupported versions, duplicate IDs, broken references and oversized files. Never overwrite an unreadable save automatically.
