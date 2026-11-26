// Local development server. Uses dev auth: send `x-dev-user: <any id>` instead of a Cognito token.
import { createApp } from "./app";
import { createDb } from "./db/client";

if (process.env.NODE_ENV === "production") throw new Error("server.ts is for local development only");

const port = Number(process.env.PORT ?? 3000);
const { db } = createDb();
createApp({ db, devAuth: true }).listen(port, () => {
  console.log(`API listening on http://localhost:${port}/api/v1`);
});
