import { describe, expect, it, vi } from "vitest";
import * as download from "@/app/api/download/route";
import * as session from "@/app/api/session/route";
import { refused, sharks, vertical } from "../support/library";
import { addPerson, send, signIn, standIn, setupStandIn } from "./harness";

setupStandIn();

const request = (cookie?: string, body = {}) =>
  send(download.POST, { id: sharks.id, container: "MP4", resolution: 2160, ...body }, { cookie });

describe("downloading an original", () => {
  it("returns Storyblocks' own link for the chosen format", async () => {
    const cookie = await signIn(addPerson().accessKey);
    const { status, body, headers } = await request(cookie, { container: "MOV", resolution: 1080 });
    expect(status).toBe(200);
    expect(body.url).toMatch(
      /^https:\/\/d2v9y0dukr6mq2\.cloudfront\.net\/video\/content\/8180348_1080\.mov\?/,
    );
    expect(headers.get("cache-control")).toBe("no-store");
    expect(standIn.received).toHaveLength(1);
  });

  it("tells Storyblocks who is asking without naming them", async () => {
    const person = addPerson();
    const cookie = await signIn(person.accessKey);
    await request(cookie);
    await request(cookie, { resolution: 720 });
    const [first, second] = standIn.received.map(({ query }) => query.get("user_id"));
    expect(first).toMatch(/^[0-9a-f]{32}$/);
    expect(second).toBe(first);

    await request(await signIn(addPerson().accessKey));
    expect(standIn.received[2]?.query.get("user_id")).not.toBe(first);
  });

  it("passes on a refusal from Storyblocks", async () => {
    const cookie = await signIn(addPerson().accessKey);
    const { status, body } = await request(cookie, { id: refused.id, resolution: 1080 });
    expect(status).toBe(403);
    expect(body.error.code).toBe("download_not_permitted");
  });

  it("doesn't blame the plan when the API keys are wrong", async () => {
    const cookie = await signIn(addPerson().accessKey);
    vi.stubEnv("STORYBLOCKS_PRIVATE_KEY", "wrong");
    expect((await request(cookie)).body.error.code).toBe("upstream_auth");
  });

  it.each([
    ["a format the clip doesn't have", { id: vertical.id, resolution: 2160 }],
    ["a clip that no longer exists", { id: 1 }],
  ])("says when it can't offer %s", async (_, body) => {
    const cookie = await signIn(addPerson().accessKey);
    const response = await request(cookie, body);
    expect(response.status).toBe(404);
    expect(response.body.error.code).toBe("format_unavailable");
  });

  it("won't hand over a link that isn't HTTPS", async () => {
    const cookie = await signIn(addPerson().accessKey);
    standIn.fault = { body: '{"MP4":{"_2160p":"http://cdn.example/file.mp4"}}' };
    expect((await request(cookie)).status).toBe(502);
  });

  it.each([{ id: "8180348/../1" }, { id: 1.5 }, { container: "AVI" }, { resolution: 480 }])(
    "rejects %o without calling Storyblocks",
    async (body) => {
      const cookie = await signIn(addPerson().accessKey);
      expect((await request(cookie, body)).status).toBe(400);
      expect(standIn.received).toEqual([]);
    },
  );

  it("limits how fast one person can request files", async () => {
    const cookie = await signIn(addPerson().accessKey);
    const statuses = [];
    for (let count = 0; count < 11; count += 1) statuses.push((await request(cookie)).status);
    expect(statuses).toEqual([...Array(10).fill(200), 429]);
    expect(standIn.received).toHaveLength(10);
  });
});

describe("checking who may download", () => {
  const expectSignInRequired = async (cookie?: string) => {
    const { status, body } = await request(cookie);
    expect(status).toBe(401);
    expect(body.error.code).toBe("sign_in_required");
    expect(standIn.received).toEqual([]);
  };

  it("needs a session", async () => {
    addPerson();
    await expectSignInRequired();
  });

  it("rejects a forged or altered session", async () => {
    const { name, accessKey } = addPerson();
    const cookie = await signIn(accessKey);
    const [payload] = cookie.replace("session=", "").split(".");
    const claims = JSON.stringify({ user: name, expiresAt: Date.now() + 1e12 });
    const longer = Buffer.from(claims).toString("base64url");
    const signature = cookie.split(".")[1];

    await expectSignInRequired(`session=${payload}`);
    await expectSignInRequired(`session=${payload}.`);
    await expectSignInRequired(`session=${payload}.forged`);
    await expectSignInRequired(`session=${longer}.${signature}`);
    await expectSignInRequired("session=%00.%00");
  });

  it("ends a session after a week", async () => {
    const cookie = await signIn(addPerson().accessKey);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 7 * 24 * 60 * 60 * 1000 + 1);
    await expectSignInRequired(cookie);
  });

  it("ends every session of a person whose key is removed", async () => {
    const cookie = await signIn(addPerson().accessKey);
    addPerson();
    await expectSignInRequired(cookie);
  });

  it("ends sessions when a person's key is replaced", async () => {
    const { name, accessKey } = addPerson();
    const cookie = await signIn(accessKey);
    vi.stubEnv("ACCESS_KEYS", `${name}:${"0".repeat(64)}`);
    await expectSignInRequired(cookie);
  });

  it.each([
    ["no access keys", { ACCESS_KEYS: "" }],
    ["a malformed access key", { ACCESS_KEYS: "alice:my-password" }],
    ["no session secret", { SESSION_SECRET: "" }],
    ["a short session secret", { SESSION_SECRET: "short" }],
  ])("keeps downloads off with %s", async (_, env) => {
    addPerson();
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    const { status, body } = await request();
    expect(status).toBe(503);
    expect(body.error.code).toBe("downloads_not_configured");
  });
});

describe("signing in and out", () => {
  it("sets a cookie that scripts can't read and other sites can't use", async () => {
    const { accessKey } = addPerson();
    const { status, headers, body } = await send(session.POST, { accessKey: ` ${accessKey}\n` });
    expect(status).toBe(200);
    expect(headers.get("set-cookie")).toMatch(/HttpOnly/i);
    expect(headers.get("set-cookie")).toMatch(/SameSite=strict/i);
    expect(JSON.stringify(body)).not.toContain("session");
  });

  it("refuses a wrong key", async () => {
    addPerson();
    const { status, headers, body } = await send(session.POST, { accessKey: "guess" });
    expect(status).toBe(401);
    expect(body.error.code).toBe("invalid_access_key");
    expect(headers.get("set-cookie")).toBeNull();
  });

  it("limits guessing", async () => {
    addPerson();
    const statuses = [];
    for (let count = 0; count < 11; count += 1) {
      statuses.push((await send(session.POST, { accessKey: "guess" })).status);
    }
    expect(statuses).toEqual([...Array(10).fill(401), 429]);
  });

  it("clears the cookie on sign-out", async () => {
    const { headers } = await send(session.DELETE, {}, { method: "DELETE" });
    expect(headers.get("set-cookie")).toMatch(/^session=;.*Max-Age=0/i);
  });
});
