# CUCS@Yeshwanthpur – Games

Team games for the event, with one shared leaderboard:

- **Guess Game**: a photo is hidden behind cubes (3×3, 4×4 or 5×5). The team asks for cubes, then says a name. The host presses **Reveal**, then **Correct** or **Wrong**. Points are automatic: start at 100, the first cube is free, then −10 per cube, minimum 10. All of these numbers can be changed in Admin → Settings.
- **Formation Making** and **Cup Game**: the admin enters each team's marks, round by round.
- **Leaderboard**: totals of all three games. It refreshes by itself and anyone can view it.

Only the admin can add teams, run games, enter marks and upload photos.

## Put it online (Vercel)

1. Import this GitHub repository in Vercel (**Add New → Project**). Leave the build settings empty; `vercel.json` handles them.
2. In the project, open **Storage → Create Database → Neon (Postgres)** and connect it to the project. This adds `DATABASE_URL` automatically.
3. Open **Settings → Environment Variables** and add `ADMIN_PASSWORD` with the password you want for admin login.
4. Open **Deployments**, and on the latest one choose **Redeploy**, so the database and password are picked up.
5. Open the site, click **Admin login**, then upload photos in **Admin → Photos** and add teams with **Add Team**.

The database tables are created automatically on first use.

## Run it on your computer

```
npm install
npm run dev
```

Then open http://localhost:5500. Locally the admin password is `admin` (or set `ADMIN_PASSWORD`), and data is stored in the `.data/` folder, so no database account is needed.

## Project layout

- `public/`: the website (HTML, CSS, and one JS file per screen in `public/js/views/`)
- `api/main.js`: the Vercel serverless function; every `/api/*` request goes here
- `lib/api.js`: all API routes; `lib/db.js`: database; `lib/auth.js`: admin login
- `server.js`: local development server
