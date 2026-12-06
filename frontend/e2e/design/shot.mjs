// Capture our quiz v2 question screen at 1440x900, the design's own frame.
import { chromium } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const API = process.env.API_URL ?? "http://localhost:5050";
const USER = process.env.QUIZ_USER ?? "user_101943847465851028450";
const OUT = process.env.OUT ?? "app-q1.png";

const W = Number(process.env.W ?? 1440);
const H = Number(process.env.H ?? 900);
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
await ctx.request.post(`${API}/api/auth/test-login`, {
  data: { user_id: USER },
  headers: { Origin: API },
});
const p = await ctx.newPage();
const session = process.env.SESSION_ID;
await p.goto(session ? `${APP}/quiz/session/${session}?from=hub` : `${APP}/quiz?from=hub`);
await p.waitForTimeout(4000);

const start = p.getByRole("button", { name: /Start session/i });
if (await start.count()) {
  await start.first().click();
  await p.waitForTimeout(3000);
}

console.log(
  JSON.stringify(
    await p.evaluate(() => ({
      url: location.pathname,
      screen: document.querySelector('[data-testid="quiz-v2-root"]')?.dataset.screen ?? null,
      text: document.body.innerText.slice(0, 400),
    })),
    null,
    1,
  ),
);
await p.screenshot({ path: OUT });
await b.close();
