import { describe, expect, it } from "vitest";

import type { ConnectionProfile } from "../../ipc";
import { mysqlDriver, postgresDriver, sqliteDriver } from "../../test/fixtures";
import { connectionUrl, draftFromUrl, lenientDecode, parseConnectionUrl } from "./connectionUrl";
import { emptyDraft } from "./draft";

const parsed = (text: string) => {
  const result = parseConnectionUrl(text);
  if (!result.ok) throw new Error(result.error);
  return result.value;
};
const refused = (text: string) => {
  const result = parseConnectionUrl(text);
  return result.ok ? null : result.error;
};

describe("parseConnectionUrl", () => {
  it.each([
    ["postgres://ann@db.example.com:6543/shop", "postgres", 6543],
    ["postgresql://ann@db.example.com/shop", "postgres", null],
    ["mysql://ann@db.example.com:3307/shop", "mysql", 3307],
    ["mariadb://ann@db.example.com/shop", "mysql", null],
  ])("reads %s", (text, driver, port) => {
    expect(parsed(text)).toEqual({
      driver,
      host: "db.example.com",
      port,
      user: "ann",
      password: null,
      database: "shop",
      filePath: null,
      tlsMode: null,
    });
  });

  it("reads Redis, with rediss meaning TLS", () => {
    expect(parsed("redis://:secret@cache:6380/2")).toMatchObject({
      driver: "redis",
      host: "cache",
      port: 6380,
      user: null,
      password: "secret",
      database: "2",
      tlsMode: null,
    });
    expect(parsed("rediss://cache")).toMatchObject({ driver: "redis", tlsMode: "verify-full" });
  });

  it("reads SQLite and file paths", () => {
    expect(parsed("sqlite:///Users/ann/shop.db")).toMatchObject({
      driver: "sqlite",
      filePath: "/Users/ann/shop.db",
      host: null,
    });
    expect(parsed("sqlite:/tmp/a%20b.db").filePath).toBe("/tmp/a b.db");
    expect(parsed("file:/tmp/x.sqlite").filePath).toBe("/tmp/x.sqlite");
    expect(refused("sqlite:")).toMatch(/path/);
  });

  it("drops IPv6 brackets", () => {
    expect(parsed("postgres://[::1]:5433/db")).toMatchObject({ host: "::1", port: 5433 });
    expect(parsed("postgres://[fe80::1%25en0]/db").host).toBe("fe80::1%en0");
  });

  it("decodes escapes and keeps a % that is not one", () => {
    expect(parsed("postgres://ann%40corp:p%40ss@h/my%20db")).toMatchObject({
      user: "ann@corp",
      password: "p@ss",
      database: "my db",
    });
    expect(parsed("postgres://ann:100%off@h/db").password).toBe("100%off");
    expect(parsed("postgres://ann:p@ss@h/db")).toMatchObject({ password: "p@ss", host: "h" });
    expect(lenientDecode("a%zz%41%e2%82%ac%")).toBe("a%zzA€%");
    expect(lenientDecode("%ff")).toBe("%ff");
  });

  it.each([
    ["postgres://h/db?sslmode=verify-full", "verify-full"],
    ["postgres://h/db?sslmode=allow", "prefer"],
    ["postgres://h/db?application_name=x&sslmode=require", "require"],
    ["mysql://h/db?ssl-mode=VERIFY_IDENTITY", "verify-full"],
    ["mysql://h/db?ssl-mode=disabled", "disable"],
    ["mysql://h/db?sslmode=verify-ca", "verify-ca"],
  ])("reads the TLS mode of %s", (text, mode) => {
    expect(parsed(text).tlsMode).toBe(mode);
  });

  it.each([
    ["", /Paste/],
    ["oracle://h/db", /oracle/],
    ["postgres//h/db", /scheme/],
    ["postgres://h:99999/db", /port/],
    ["postgres://h:abc/db", /port/],
    ["postgres:///db", /host/],
    ["postgres://h/db?sslmode=sometimes", /sometimes/],
  ])("refuses %s", (text, reason) => {
    expect(refused(text)).toMatch(reason);
  });
});

const profile = (patch: Partial<ConnectionProfile>): ConnectionProfile => ({
  id: "c1",
  name: "Shop",
  driver: "postgres",
  color: null,
  readOnly: false,
  host: "db.example.com",
  port: 5432,
  database: "shop",
  user: "ann",
  filePath: null,
  options: {},
  tls: { mode: "verify-full", caFile: null, certFile: null, keyFile: null },
  ssh: null,
  // A stored password is never part of the URL.
  savedSecrets: ["db_password"],
  alwaysPreview: false,
  folder: null,
  queryTimeoutSecs: null,
  ...patch,
});

describe("connectionUrl", () => {
  it("builds a URL without a password or SSH, encoding user and database", () => {
    expect(connectionUrl(profile({}))).toBe(
      "postgresql://ann@db.example.com:5432/shop?sslmode=verify-full",
    );
    expect(connectionUrl(profile({ user: "ann@corp", database: "my db/x" }))).toBe(
      "postgresql://ann%40corp@db.example.com:5432/my%20db%2Fx?sslmode=verify-full",
    );
  });

  it("brackets IPv6 and leaves out what is not set", () => {
    expect(connectionUrl(profile({ host: "::1", port: null, user: null, database: null }))).toBe(
      "postgresql://[::1]/?sslmode=verify-full",
    );
  });

  it("uses each driver's scheme and TLS parameter", () => {
    expect(
      connectionUrl(profile({ driver: "mysql", tls: { ...profile({}).tls, mode: "verify-ca" } })),
    ).toBe("mysql://ann@db.example.com:5432/shop?ssl-mode=VERIFY_CA");
    expect(connectionUrl(profile({ driver: "redis", user: null, database: "3", port: 6379 }))).toBe(
      "rediss://db.example.com:6379/3",
    );
    expect(
      connectionUrl(
        profile({
          driver: "redis",
          user: null,
          database: null,
          tls: { ...profile({}).tls, mode: "disable" },
        }),
      ),
    ).toBe("redis://db.example.com:5432");
    expect(connectionUrl(profile({ driver: "sqlite", filePath: "/tmp/a b.db" }))).toBe(
      "sqlite:///tmp/a%20b.db",
    );
  });

  it("round-trips through the parser", () => {
    const url = connectionUrl(profile({ user: "a:b", database: "x?y" }));
    expect(parsed(url)).toMatchObject({ user: "a:b", database: "x?y", tlsMode: "verify-full" });
  });
});

describe("draftFromUrl", () => {
  const drivers = [sqliteDriver, postgresDriver, mysqlDriver];
  const fresh = { ...emptyDraft(sqliteDriver), name: "Shop", folder: "Work" };

  it("switches a new connection to the URL's type and keeps its name and folder", () => {
    const fill = draftFromUrl(fresh, parsed("postgres://ann:pw@db.example.com/shop"), drivers);

    expect(fill).toMatchObject({
      ok: true,
      tlsSet: false,
      password: "pw",
      draft: {
        driver: "postgres",
        name: "Shop",
        folder: "Work",
        host: "db.example.com",
        port: postgresDriver.defaultPort,
        user: "ann",
        database: "shop",
      },
    });
  });

  it("takes the URL's TLS mode when the driver offers it", () => {
    const base = emptyDraft(postgresDriver);
    const fill = draftFromUrl(base, parsed("postgres://h/db?sslmode=require"), drivers);

    expect(fill).toMatchObject({ ok: true, tlsSet: true, draft: { tls: { mode: "require" } } });
  });

  it("refuses another type's URL for a saved connection, or a missing driver", () => {
    const saved = { ...emptyDraft(postgresDriver), id: "c1" };

    expect(draftFromUrl(saved, parsed("mysql://h/db"), drivers)).toMatchObject({ ok: false });
    expect(draftFromUrl(fresh, parsed("redis://h"), drivers)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/redis/) as unknown,
    });
  });

  it("fills a file path for SQLite", () => {
    const fill = draftFromUrl(emptyDraft(postgresDriver), parsed("sqlite:/tmp/x.db"), drivers);

    expect(fill).toMatchObject({ ok: true, draft: { driver: "sqlite", filePath: "/tmp/x.db" } });
  });
});
