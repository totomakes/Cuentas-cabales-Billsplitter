// Local dev entrypoint. On Vercel the app is served via api/index.js instead.
import { app, startupNote } from "./lib/app.js";

const PORT = process.env.PORT || 4177;
app.listen(PORT, "0.0.0.0", () => {
  console.log(`${startupNote()}`);
  console.log(`Listening on http://localhost:${PORT}`);
});
