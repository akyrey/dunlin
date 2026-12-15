/** Connection URLs (task 11.18): fill the form from one, or copy a profile as one. Pure.
 *
 * Parsed by hand rather than with `URL`, which treats these schemes as opaque, mishandles IPv6
 * hosts in them and throws on a `%` that is not an escape. */
import type {
  ConnectionDraft,
  ConnectionProfile,
  DriverInfo,
  DriverKind,
  TlsMode,
} from "../../ipc";
import { defaultTlsMode, emptyDraft } from "./draft";

export type ParsedConnectionUrl = {
  driver: DriverKind;
  host: string | null;
  port: number | null;
  user: string | null;
  /** For the form's password field only; never written to the profile. */
  password: string | null;
  database: string | null;
  filePath: string | null;
  /** `null` when the URL does not say. */
  tlsMode: TlsMode | null;
};

export type UrlParse = { ok: true; value: ParsedConnectionUrl } | { ok: false; error: string };

const NETWORK_SCHEMES: Record<string, DriverKind> = {
  postgres: "postgres",
  postgresql: "postgres",
  mysql: "mysql",
  mariadb: "mysql",
  redis: "redis",
  rediss: "redis",
};
const FILE_SCHEMES = new Set(["sqlite", "file"]);
const MAX_PORT = 65_535;

/** libpq's `sslmode` values; `allow` is the nearest the app offers, `prefer`. */
const PG_MODES: Record<string, TlsMode> = {
  disable: "disable",
  allow: "prefer",
  prefer: "prefer",
  require: "require",
  "verify-ca": "verify-ca",
  "verify-full": "verify-full",
};
/** MySQL's `ssl-mode` values, case-insensitive. */
const MYSQL_MODES: Record<string, TlsMode> = {
  disabled: "disable",
  preferred: "prefer",
  required: "require",
  verify_ca: "verify-ca",
  verify_identity: "verify-full",
};
const MYSQL_MODE_NAMES: Record<TlsMode, string> = {
  disable: "DISABLED",
  prefer: "PREFERRED",
  require: "REQUIRED",
  "verify-ca": "VERIFY_CA",
  "verify-full": "VERIFY_IDENTITY",
};

/** Decodes each run of valid `%XX` escapes; anything else, a lone `%` included, stays as is. */
export function lenientDecode(text: string): string {
  return text.replace(/(?:%[0-9a-fA-F]{2})+/g, (run) => {
    try {
      return decodeURIComponent(run);
    } catch {
      // Not UTF-8: keep the escapes as written.
      return run;
    }
  });
}

const fail = (error: string): UrlParse => ({ ok: false, error });
const orNull = (text: string | undefined): string | null =>
  text === undefined || text === "" ? null : lenientDecode(text);

type TlsRead = { mode: TlsMode | null } | { error: string };

function tlsFrom(query: string, scheme: string): TlsRead {
  const params = new URLSearchParams(query);
  const pg = params.get("sslmode");
  const mysql = params.get("ssl-mode");
  if (pg !== null) {
    const mode = PG_MODES[pg.toLowerCase()];
    return mode ? { mode } : { error: `Unknown sslmode "${pg}"` };
  }
  if (mysql !== null) {
    const mode = MYSQL_MODES[mysql.toLowerCase()];
    return mode ? { mode } : { error: `Unknown ssl-mode "${mysql}"` };
  }
  return { mode: scheme === "rediss" ? "verify-full" : null };
}

function parseFile(scheme: string, rest: string): UrlParse {
  // sqlite:///abs, sqlite:/abs and sqlite://abs all name the path after the slashes.
  const path = lenientDecode(rest.replace(/^\/\/(?=\/)/, "").replace(/^\/\/(?!\/)/, ""));
  if (!path) return fail(`A ${scheme}: URL needs a file path`);
  const value: ParsedConnectionUrl = {
    driver: "sqlite",
    host: null,
    port: null,
    user: null,
    password: null,
    database: null,
    filePath: path,
    tlsMode: null,
  };
  return { ok: true, value };
}

/** `user:password@host:port` and the rest, split where a URL allows `@`, `:` and `/`. */
function parseAuthority(authority: string) {
  const at = authority.lastIndexOf("@");
  const userInfo = at >= 0 ? authority.slice(0, at) : undefined;
  const hostPort = at >= 0 ? authority.slice(at + 1) : authority;
  const colon = userInfo?.indexOf(":") ?? -1;
  const user = colon >= 0 ? userInfo?.slice(0, colon) : userInfo;
  const password = colon >= 0 ? userInfo?.slice(colon + 1) : undefined;
  const bracketed = /^\[([^\]]+)\](?::(.*))?$/.exec(hostPort);
  const [host, port] = bracketed
    ? [bracketed[1], bracketed[2]]
    : [hostPort.split(":")[0], hostPort.includes(":") ? hostPort.split(":")[1] : undefined];
  return { user, password, host, port };
}

/** Reads a connection URL, or says why it cannot. */
export function parseConnectionUrl(text: string): UrlParse {
  const trimmed = text.trim();
  if (!trimmed) return fail("Paste a connection URL");
  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):(.*)$/s.exec(trimmed);
  if (!schemeMatch) return fail("The URL has no scheme, such as postgres://");
  const scheme = (schemeMatch[1] ?? "").toLowerCase();
  const rest = schemeMatch[2] ?? "";
  if (FILE_SCHEMES.has(scheme)) return parseFile(scheme, rest);
  const driver = NETWORK_SCHEMES[scheme];
  if (!driver) return fail(`Dunlin does not know ${scheme}: URLs`);
  if (!rest.startsWith("//")) return fail(`A ${scheme} URL starts with ${scheme}://, the scheme`);

  const [beforeQuery = "", query = ""] = rest.slice(2).split(/\?(.*)/s);
  const slash = beforeQuery.indexOf("/");
  const authority = slash >= 0 ? beforeQuery.slice(0, slash) : beforeQuery;
  const path = slash >= 0 ? beforeQuery.slice(slash + 1) : "";
  const { user, password, host, port } = parseAuthority(authority);
  if (!host) return fail("The URL has no host");
  const portNumber = port === undefined || port === "" ? null : Number(port);
  if (
    portNumber !== null &&
    !(Number.isInteger(portNumber) && portNumber >= 1 && portNumber <= MAX_PORT)
  ) {
    return fail(`"${port ?? ""}" is not a port number`);
  }
  const tls = tlsFrom(query, scheme);
  if ("error" in tls) return fail(tls.error);
  const value: ParsedConnectionUrl = {
    driver,
    host: lenientDecode(host),
    port: portNumber,
    user: orNull(user),
    password: password === undefined ? null : lenientDecode(password),
    database: orNull(path),
    filePath: null,
    tlsMode: tls.mode,
  };
  return { ok: true, value };
}

const encode = (text: string) => encodeURIComponent(text);

/** The profile as a URL: no password and no SSH settings, user and database percent-encoded. */
export function connectionUrl(profile: ConnectionProfile): string {
  if (profile.driver === "sqlite") return `sqlite://${encodeURI(profile.filePath ?? "")}`;
  const mode = profile.tls.mode;
  const scheme =
    profile.driver === "postgres"
      ? "postgresql"
      : profile.driver === "redis"
        ? mode === "disable"
          ? "redis"
          : "rediss"
        : "mysql";
  const host = profile.host ?? "";
  const hostPart = host.includes(":") ? `[${host}]` : host;
  const user = profile.user ? `${encode(profile.user)}@` : "";
  const port = profile.port !== null ? `:${String(profile.port)}` : "";
  const database = profile.database ? encode(profile.database) : "";
  const query =
    profile.driver === "postgres"
      ? `?sslmode=${mode}`
      : profile.driver === "mysql"
        ? `?ssl-mode=${MYSQL_MODE_NAMES[mode]}`
        : "";
  const path = profile.driver === "redis" && !database ? "" : `/${database}`;
  return `${scheme}://${user}${hostPart}${port}${path}${query}`;
}

export type UrlFill =
  | { ok: true; draft: ConnectionDraft; tlsSet: boolean; password: string | null }
  | { ok: false; error: string };

/**
 * `current` filled from `url`. A new connection switches to the URL's database type, keeping
 * its name, colour and folder; a saved one keeps its type and refuses another's URL.
 */
export function draftFromUrl(
  current: ConnectionDraft,
  url: ParsedConnectionUrl,
  drivers: readonly DriverInfo[],
): UrlFill {
  const driver = drivers.find((d) => d.kind === url.driver);
  if (!driver) return { ok: false, error: `Dunlin has no ${url.driver} driver` };
  if (current.driver !== url.driver && current.id !== null) {
    return { ok: false, error: `This connection is not ${driver.label}; the URL is` };
  }
  const base: ConnectionDraft =
    current.driver === url.driver
      ? current
      : {
          ...emptyDraft(driver),
          name: current.name,
          color: current.color,
          readOnly: current.readOnly,
          alwaysPreview: current.alwaysPreview,
          folder: current.folder,
          queryTimeoutSecs: current.queryTimeoutSecs,
        };
  if (driver.endpoint === "file") {
    return { ok: true, draft: { ...base, filePath: url.filePath }, tlsSet: false, password: null };
  }
  const tlsSet = url.tlsMode !== null && driver.tlsModes.includes(url.tlsMode);
  const mode = tlsSet && url.tlsMode ? url.tlsMode : defaultTlsMode(driver, url.host);
  const draft: ConnectionDraft = {
    ...base,
    host: url.host,
    port: url.port ?? driver.defaultPort,
    user: url.user,
    database: url.database,
    tls: { ...base.tls, mode },
  };
  return { ok: true, draft, tlsSet, password: url.password };
}
