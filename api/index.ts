// The Vercel Function: the Express API from server/app.ts. vercel.json routes /api/* here and serves the React
// build from dist/ itself.
import { createApp } from "../server/app";

export default createApp();
