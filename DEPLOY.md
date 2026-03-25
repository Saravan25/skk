# 👑 Raja Rani — Netlify Deploy Guide

## How it works
- `index.html`          → the game UI (hosted on Netlify)
- `netlify/functions/game.mjs` → all game logic as a Netlify Function
- `@netlify/blobs`      → built-in Netlify key-value store (no extra account needed!)
- Players poll every 2.5 seconds to sync game state

---

## Deploy Steps

### Step 1 — Create a free Netlify account
Go to https://netlify.com and sign up (free, no credit card)

### Step 2 — Push to GitHub
```bash
git init
git add .
git commit -m "Raja Rani multiplayer"

# Create a new repo on github.com, then:
git remote add origin https://github.com/YOUR_USERNAME/raja-rani.git
git push -u origin main
```

### Step 3 — Connect to Netlify
1. Go to https://app.netlify.com
2. Click **Add new site → Import an existing project**
3. Choose **GitHub** → select your `raja-rani` repo
4. Build settings are auto-detected from `netlify.toml`
5. Click **Deploy site**

### Step 4 — Enable Netlify Blobs
Netlify Blobs is enabled automatically when you deploy a function that uses it.
No extra config needed!

### Step 5 — Share your link!
Netlify gives you a URL like:
```
https://raja-rani-abc123.netlify.app
```
Share this with friends — they open it on any phone or laptop, anywhere in the world!

---

## Optional: Custom domain
In Netlify dashboard → Domain settings → Add custom domain
e.g. `rajarani.yourdomain.com`

---

## Testing locally before deploying

Install Netlify CLI:
```bash
npm install -g netlify-cli
npm install
netlify dev
```
Then open http://localhost:8888

---

## File structure
```
raja-rani/
├── index.html                  ← Game frontend
├── netlify.toml                ← Netlify config
├── package.json                ← Node dependencies
└── netlify/
    └── functions/
        └── game.mjs            ← Game logic (serverless function)
```
