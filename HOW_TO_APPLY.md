# How to apply this update

If you already have the app running, use `UPDATE_V2.md`.

If you are starting fresh:

1. `npm install`
2. Copy `.env.example` to `.env.local` and add your keys.
3. Run `0001_init.sql` and then `0002_discovery_lifecycle.sql` in Supabase SQL Editor.
4. `npm run dev`
5. Open `http://localhost:3000`
