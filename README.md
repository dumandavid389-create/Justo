# Justo AI

A small Express + OpenAI starter with chat, optional web search, voice transcription, image generation, and image editing.

## Run locally
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and add your OpenAI API key.
4. Run `npm start` and open `http://localhost:3000`.

## Environment
- `OPENAI_API_KEY` — required secret. Never commit `.env` or expose the key in browser code.
- `OPENAI_MODEL` — defaults to `gpt-6.1-sol`.
- `OPENAI_IMAGE_MODEL` — defaults to `gpt-image-2.6-sunburst`.
- `PORT` — defaults to `3000`.

## Deploy
Connect this repository to a Node.js host, set `OPENAI_API_KEY` as a secret environment variable, install with `npm install`, and start with `npm start`.

## API routes
- `POST /api/chat`
- `POST /api/image`
- `POST /api/image/edit`
- `POST /api/transcribe`
- `GET /health`

This starter does not yet include user authentication, rate limiting, or usage quotas. Add those before exposing it publicly. Generative image editing cannot guarantee pixel-perfect preservation.
