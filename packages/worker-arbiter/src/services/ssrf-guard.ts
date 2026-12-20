export const MAX_PAYLOAD_BYTES = 1048576; // 1 MB
export const UPSTREAM_TIMEOUT_MS = 8000; // 8000 ms max timeout

export const OPT_OUT_DOMAINS = new Set<string>([
  "x402-trust.com",
  "www.x402-trust.com"
]);

export interface SsrfCheckResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Validates a target URL against SSRF attack vectors and protocol policies
 */
export function validateTargetUrl(targetUrl: string, environment?: string): SsrfCheckResult {
  let url: URL;
  try {
    url = new URL(targetUrl);
  } catch {
    return { allowed: false, reason: "SSRF_GUARD: Malformed or unparseable target URL" };
  }

  const hostname = url.hostname.toLowerCase().replace(/\.+$/, "");

  // 1. Publisher Opt-Out Check (Applies in all environments)
  if (OPT_OUT_DOMAINS.has(hostname)) {
    return {
      allowed: false,
      reason: `PUBLISHER_OPT_OUT: Domain "${hostname}" has opted out of third-party proxy wrapping and directory indexing.`
    };
  }

  const isProduction = environment === "production";

  // 2. Protocol validation
  if (url.protocol !== "https:") {
    if (
      !isProduction &&
      url.protocol === "http:" &&
      (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1" || hostname === "[::1]")
    ) {
      // Allowed strictly for local test/dev environments
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: "SSRF_GUARD: Only secure HTTPS protocols are permitted in production"
    };
  }

  // 3. Production SSRF blocklists (Private IP ranges, Cloud Metadata, Localhost, DNS rebinding)
  if (isProduction) {
    // Check internal domains & wildcard DNS-rebinding services (with trailing dots already stripped)
    const rebindingSuffixes = [
      ".internal",
      ".local",
      ".localhost",
      ".nip.io",
      ".sslip.io",
      ".xip.io",
      ".localtest.me",
      ".lvh.me",
      ".vcap.me",
      ".traefik.me"
    ];
    if (
      !hostname ||
      hostname === "localhost" ||
      hostname === "0.0.0.0" ||
      hostname === "metadata.google.internal" ||
      rebindingSuffixes.some((suffix) => hostname === suffix.slice(1) || hostname.endsWith(suffix))
    ) {
      return {
        allowed: false,
        reason: `SSRF_GUARD: Access to internal or DNS-rebinding host "${hostname}" is forbidden`
      };
    }

    // Block single-integer / hex / octal IPv4 literal bypasses (e.g. 2130706433, 0x7f000001, 0177.0.0.1)
    if (/^(0x[0-9a-f]+|\d+)$/i.test(hostname) || /^0\d+\./.test(hostname)) {
      return {
        allowed: false,
        reason: `SSRF_GUARD: Encoded numeric IP host "${hostname}" is forbidden`
      };
    }

    // Check IPv4 ranges
    const ipv4Match = hostname.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
    if (ipv4Match) {
      const a = parseInt(ipv4Match[1], 10);
      const b = parseInt(ipv4Match[2], 10);

      // 127.0.0.0/8 (Loopback)
      if (a === 127) {
        return { allowed: false, reason: `SSRF_GUARD: Loopback IP "${hostname}" is forbidden` };
      }
      // 10.0.0.0/8 (Private Class A)
      if (a === 10) {
        return { allowed: false, reason: `SSRF_GUARD: Private Class A IP "${hostname}" is forbidden` };
      }
      // 100.64.0.0/10 (Carrier-Grade NAT)
      if (a === 100 && b >= 64 && b <= 127) {
        return { allowed: false, reason: `SSRF_GUARD: Carrier-Grade NAT IP "${hostname}" is forbidden` };
      }
      // 172.16.0.0/12 (Private Class B)
      if (a === 172 && b >= 16 && b <= 31) {
        return { allowed: false, reason: `SSRF_GUARD: Private Class B IP "${hostname}" is forbidden` };
      }
      // 192.168.0.0/16 (Private Class C)
      if (a === 192 && b === 168) {
        return { allowed: false, reason: `SSRF_GUARD: Private Class C IP "${hostname}" is forbidden` };
      }
      // 169.254.0.0/16 (Link-local & Cloud Metadata e.g. AWS/GCP/Azure 169.254.169.254)
      if (a === 169 && b === 254) {
        return { allowed: false, reason: `SSRF_GUARD: Cloud metadata / Link-local IP "${hostname}" is forbidden` };
      }
      // 0.0.0.0/8 & multicast/reserved >= 224
      if (a === 0 || a >= 224) {
        return { allowed: false, reason: `SSRF_GUARD: Reserved / multicast IP "${hostname}" is forbidden` };
      }
    }

    // Check IPv6 (including bracketed forms and IPv4-mapped ::ffff: addresses)
    const bareV6 = hostname.replace(/^\[|\]$/g, "");
    if (
      bareV6 === "::1" ||
      bareV6 === "::" ||
      bareV6.startsWith("fe80:") ||
      bareV6.startsWith("fc00:") ||
      bareV6.startsWith("fd") ||
      bareV6.startsWith("::ffff:") ||
      bareV6.startsWith("0:0:0:0:0:ffff:")
    ) {
      return {
        allowed: false,
        reason: `SSRF_GUARD: Private, mapped, or loopback IPv6 "${hostname}" is forbidden`
      };
    }
  }

  return { allowed: true };
}
