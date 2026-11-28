/**
 * The Mital Infosys gateway - the same one LiveConsole Quote sends through, and the reason
 * the shape of this file is not up for debate: it is what that service actually accepts.
 *
 * Everything is form-urlencoded, `token` and `device` identify the sender, and a reply is
 * JSON with an `ok` flag. Media is attached by giving it a **public URL** - the gateway
 * downloads the file itself rather than being handed the bytes, which is why
 * `APP_BASE_URL` has to be reachable from outside in production.
 */

export interface WhatsappConfig {
  apiUrl: string;
  token: string;
  device?: string;
}

export interface ProviderReply {
  ok: boolean;
  error?: string;
  [key: string]: unknown;
}

const TIMEOUT_MS = 20_000;

/**
 * Always resolves. A gateway that is down, slow, or answering with an HTML error page is
 * an ordinary Tuesday, and every caller here wants to report it rather than throw.
 */
const call = async (
  method: 'GET' | 'POST',
  url: string,
  params: Record<string, string | undefined>,
): Promise<ProviderReply> => {
  const body = new URLSearchParams(
    Object.entries(params).filter((pair): pair is [string, string] => Boolean(pair[1])),
  ).toString();

  const target = method === 'GET' && body ? `${url}?${body}` : url;

  try {
    const res = await fetch(target, {
      method,
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...(method === 'POST'
        ? { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }
        : {}),
    });

    const text = await res.text();
    try {
      return JSON.parse(text) as ProviderReply;
    } catch {
      return {
        ok: false,
        error: `The WhatsApp service answered with something unexpected (HTTP ${res.status})`,
      };
    }
  } catch (err) {
    const reason = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `Could not reach the WhatsApp service (${
        reason === 'The operation was aborted due to timeout' ? 'it did not answer in time' : reason
      })`,
    };
  }
};

const base = (cfg: WhatsappConfig) => cfg.apiUrl.replace(/\/+$/, '');
const auth = (cfg: WhatsappConfig) => ({ token: cfg.token, device: cfg.device });

/**
 * `url` is the gateway's own name for the media parameter - taken from the working
 * integration, not from the documentation.
 */
export const sendMessage = (
  cfg: WhatsappConfig,
  to: string,
  message: string,
  mediaUrl?: string | null,
) => call('POST', `${base(cfg)}/send`, { ...auth(cfg), to, message, url: mediaUrl ?? undefined });

/** Credits left, and what has already gone out today. */
export const getBalance = (cfg: WhatsappConfig) => call('GET', `${base(cfg)}/balance`, auth(cfg));

/** Whether the WhatsApp number itself is still linked to the gateway and online. */
export const getDeviceStatus = (cfg: WhatsappConfig) =>
  call('GET', `${base(cfg)}/status`, auth(cfg));
