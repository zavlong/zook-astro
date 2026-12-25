# Cellmaster Auto-Commit & Live Firebase Deploy

Whenever code or assets are modified, created, or deleted in `c:\Users\zavie\Downloads\Cellmaster`:
1. Verify build integrity (`cd c:\Users\zavie\Downloads\Cellmaster; npm.cmd run build`).
2. Stage and commit all changes inside `c:\Users\zavie\Downloads\Cellmaster` (`git add .`, `git commit -m "..."`).
3. Deploy live to Firebase Hosting (`npx.cmd firebase-tools deploy --only hosting`, site `https://zellmaker.web.app`).
4. Include the commit hash and live deployment URL in the response to the user.
