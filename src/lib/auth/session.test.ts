import { createHmac } from "node:crypto";

const mockJar = new Map<string, string>();
const mockRevoked = new Set<string>();

jest.mock("server-only", () => ({}), { virtual: true });
jest.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      mockJar.has(name) ? { value: mockJar.get(name) } : undefined,
    set: (name: string, value: string) => mockJar.set(name, value),
    delete: (name: string) => mockJar.delete(name),
  }),
}));
jest.mock("@/lib/db/revoked-sessions", () => ({
  revokeSessionId: async (id: string) => {
    mockRevoked.add(id);
  },
  isSessionIdRevoked: async (id: string) => mockRevoked.has(id),
}));

import {
  readOidcTransient,
  readRejectedLoginIdToken,
  setOidcTransient,
  setRejectedLoginIdToken,
} from "./oidc-transient";
import {
  endSession,
  getSession,
  requireSession,
  setSession,
  updateSession,
  type SessionUser,
} from "./session";

const SECRET = "secret-factice-pour-les-tests";
const HOUR_MS = 60 * 60 * 1000;
const agent: SessionUser = {
  sub: "sub",
  email: "agent@commune.fr",
  givenName: "",
  familyName: "",
  communeSiret: "",
  communeInsee: "01001",
  communeName: "",
  scopes: [],
};
const support: SessionUser = {
  ...agent,
  email: "support@anct.fr",
  superAdmin: true,
};

const originalEnv = process.env;

beforeEach(() => {
  process.env = {
    ...originalEnv,
    SESSION_SECRET: SECRET,
    SUPER_ADMIN_EMAILS: support.email,
  };
  mockJar.clear();
  mockRevoked.clear();
  jest.useFakeTimers({ now: new Date("2026-01-01T00:00:00Z") });
});

afterEach(() => {
  process.env = originalEnv;
  jest.useRealTimers();
});

describe("session", () => {
  it.each([
    ["8 h pour un agent", agent, 8],
    ["2 h pour le support", support, 2],
  ])("expire côté serveur au bout de %s", async (_label, user, hours) => {
    await setSession(user);
    jest.advanceTimersByTime(hours * HOUR_MS - 1000);
    expect(await getSession()).toEqual(user);
    jest.advanceTimersByTime(1000);
    await expect(requireSession()).rejects.toThrow("UNAUTHENTICATED");
  });

  it("refuse une copie du cookie après la déconnexion, sans fermer les autres sessions", async () => {
    await setSession(agent);
    const other = mockJar.get("mdg_session")!;
    await setSession(agent);
    const copy = mockJar.get("mdg_session")!;
    await endSession();
    expect(mockJar.has("mdg_session")).toBe(false);

    mockJar.set("mdg_session", copy);
    expect(await getSession()).toBeNull();
    mockJar.set("mdg_session", other);
    expect(await getSession()).toEqual(agent);
  });

  it("garde l'échéance et l'identifiant au changement de commune", async () => {
    await setSession(support);
    const before = mockJar.get("mdg_session")!;
    jest.advanceTimersByTime(HOUR_MS);
    await updateSession({ communeInsee: "30228" });
    const after = mockJar.get("mdg_session")!;
    expect((await getSession())?.communeInsee).toBe("30228");

    jest.advanceTimersByTime(HOUR_MS);
    expect(await getSession()).toBeNull();

    jest.setSystemTime(new Date("2026-01-01T01:00:00Z"));
    mockJar.set("mdg_session", after);
    await endSession();
    mockJar.set("mdg_session", before);
    expect(await getSession()).toBeNull();
  });

  it("refuse un cookie de l'ancien format, signé mais sans échéance", async () => {
    const payload = Buffer.from(JSON.stringify(agent)).toString("base64url");
    const sig = createHmac("sha256", SECRET).update(payload).digest("base64url");
    mockJar.set("mdg_session", `${payload}.${sig}`);
    expect(await getSession()).toBeNull();
  });
});

describe("cookies de connexion", () => {
  const transient = { state: "s", nonce: "n", codeVerifier: "v" };

  it("ne sont pas acceptés comme session", async () => {
    await setOidcTransient(transient);
    await setRejectedLoginIdToken("id-token");
    for (const name of ["mdg_oidc", "mdg_rejected_login"]) {
      mockJar.set("mdg_session", mockJar.get(name)!);
      expect(await getSession()).toBeNull();
    }
  });

  it("expirent côté serveur au bout de 10 minutes", async () => {
    await setOidcTransient(transient);
    await setRejectedLoginIdToken("id-token");
    expect(await readOidcTransient()).toEqual(transient);
    expect(await readRejectedLoginIdToken()).toBe("id-token");
    jest.advanceTimersByTime(10 * 60 * 1000);
    expect(await readOidcTransient()).toBeNull();
    expect(await readRejectedLoginIdToken()).toBeNull();
  });
});
