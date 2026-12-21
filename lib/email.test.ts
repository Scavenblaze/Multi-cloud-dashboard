import { afterEach, describe, expect, it, vi } from "vitest";
import { setupTestDb } from "@/test/db.test";
import { emailConfigured, fromHeader, renderEmail, sendEmail, senderAddress, SHARED_SENDER } from "./email";
import { saveSettings } from "./settings";

setupTestDb({ resetEach: true });

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const msg = { to: ["ops@example.com"], subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

describe("sender", () => {
  it("uses Resend's shared sender until ALERT_EMAIL_FROM is set", () => {
    expect(senderAddress()).toBe(SHARED_SENDER);
    vi.stubEnv("ALERT_EMAIL_FROM", "alerts@acme.io");
    expect(senderAddress()).toBe("alerts@acme.io");
    vi.stubEnv("ALERT_EMAIL_FROM", "Acme Alerts <alerts@acme.io>");
    expect(senderAddress()).toBe("alerts@acme.io");
  });
  it("builds a From header and strips characters that could break it", () => {
    expect(fromHeader("Cloud Costs")).toBe(`Cloud Costs <${SHARED_SENDER}>`);
    expect(fromHeader('Evil"\r\nBcc: x@y.z <a>')).toBe(`EvilBcc: x@y.z a <${SHARED_SENDER}>`);
    expect(fromHeader("  ")).toBe(SHARED_SENDER);
  });
  it("is configured only with a Resend key", () => {
    expect(emailConfigured()).toBe(false);
    vi.stubEnv("RESEND_API_KEY", "re_test");
    expect(emailConfigured()).toBe(true);
  });
});

describe("renderEmail", () => {
  it("escapes everything it is given", () => {
    const { html, text } = renderEmail({
      heading: "<script>alert(1)</script>",
      intro: `Tom & "Jerry"`,
      items: [{ tone: "bad", title: "<b>x</b>", detail: "it's" }],
    });
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(html).toContain("Tom &amp; &quot;Jerry&quot;");
    expect(html).toContain("&lt;b&gt;x&lt;/b&gt;");
    expect(html).toContain("it&#39;s");
    expect(html).toContain("#dc3c3d");
    expect(text).toContain("• <b>x</b>\n  it's");
  });
  it("colours each line by its tone", () => {
    const tones = ["bad", "warn", "ok", "info"] as const;
    const { html } = renderEmail({ heading: "h", intro: "i", items: tones.map((tone) => ({ tone, title: tone, detail: "" })) });
    const borders = [...html.matchAll(/border-left:4px solid (#[0-9a-f]{6})/g)].map((m) => m[1]);
    expect(borders).toEqual(["#dc3c3d", "#e09a00", "#0aac23", "#1b64be"]);
  });
  it("links to the dashboard only when APP_URL is set", () => {
    const opts = { heading: "h", intro: "i", items: [] };
    expect(renderEmail(opts).html).not.toContain("Open the dashboard");
    vi.stubEnv("APP_URL", 'https://dash.example.com/?a="b"');
    const { html, text } = renderEmail(opts);
    expect(html).toContain('href="https://dash.example.com/?a=&quot;b&quot;"');
    expect(text).toContain("https://dash.example.com/");
  });
});

describe("sendEmail", () => {
  it("skips without a Resend key", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendEmail(msg)).toEqual({ status: "skipped", error: expect.stringMatching(/RESEND_API_KEY/) });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("logs what it would have sent when Resend isn't set up", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn());
    await sendEmail(msg);
    await sendEmail({ ...msg, to: [] });
    expect(log.mock.calls.map((c) => c[0])).toEqual([
      `[alerts] email not configured; would send "${msg.subject}" to ${msg.to.join(", ")}`,
      `[alerts] email not configured; would send "${msg.subject}" to nobody`,
    ]);
    log.mockRestore();
  });
  it("keeps that log entry on one line, even if a service name from a CSV contains line breaks", async () => {
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    vi.stubGlobal("fetch", vi.fn());
    await sendEmail({ ...msg, subject: "Spike in EC2\n[alerts] forged entry\r" });
    expect(log.mock.calls[0]![0]).toBe(`[alerts] email not configured; would send "Spike in EC2[alerts] forged entry" to ${msg.to.join(", ")}`);
    log.mockRestore();
  });
  it("skips when there is nobody to send to", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    expect((await sendEmail({ ...msg, to: [] })).status).toBe("skipped");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("posts to Resend with the saved sender name", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    await saveSettings({ senderName: "Finance Bot" });
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await sendEmail(msg)).toEqual({ status: "sent", error: null });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer re_test");
    expect(JSON.parse(init.body as string)).toEqual({ from: `Finance Bot <${SHARED_SENDER}>`, ...msg });
  });
  it("reports Resend errors", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal("fetch", vi.fn(async () => new Response("domain not verified", { status: 403 })));
    expect(await sendEmail(msg)).toEqual({ status: "failed", error: "Resend 403: domain not verified" });
  });
  it("reports network failures", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("ECONNRESET"); }));
    expect(await sendEmail(msg)).toEqual({ status: "failed", error: "ECONNRESET" });
  });
  it("reports failures that aren't Error objects", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubGlobal("fetch", vi.fn(async () => { throw "socket hang up"; }));
    expect(await sendEmail(msg)).toEqual({ status: "failed", error: "socket hang up" });
  });
});
