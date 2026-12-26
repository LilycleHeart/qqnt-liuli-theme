'use strict';

// The only permitted operation is fetching a bounded public raster image.
// Never use the QQ browser session, cookies, auth headers or its proxy state.
const { lookup } = require('node:dns/promises');
const { get } = require('node:https');
const { BlockList, isIP } = require('node:net');
const MAX_BYTES = 8 * 1024 * 1024;
const JSON_BYTES = 64 * 1024;
const KEY = 'liuli-dsh-remote-wallpaper';
const blocked = new BlockList();
for (const subnet of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20'
]) {
  const [ip, prefix] = subnet.split('/');
  blocked.addSubnet(ip, Number(prefix), isIP(ip) === 6 ? 'ipv6' : 'ipv4');
}

function publicAddress(ip) {
  if (isIP(ip) === 4) return !blocked.check(ip, 'ipv4');
  // Global unicast only. In particular, never accept mapped IPv4 or NAT64.
  return isIP(ip) === 6 && /^[23][a-f\d]{3}:/i.test(ip) && !blocked.check(ip, 'ipv6');
}

function parseUrl(value, base) {
  if (typeof value !== 'string' || !value.trim() || value.length > 2048) throw new Error('address');
  const url = new URL(value, base);
  const name = url.hostname.replace(/^\[|\]$/g, '');
  if (url.protocol !== 'https:' || url.port || url.username || url.password || url.href.length > 2048 ||
      (!isIP(name) && (!name.includes('.') || /(?:^|\.)(localhost|local|internal|home|lan)\.?$/i.test(name)))) {
    throw new Error('address');
  }
  return url;
}

async function resolvePublic(url, resolve) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const family = isIP(hostname);
  const addresses = family ? [{ address: hostname, family }] : await resolve(hostname, { all: true });
  if (!addresses.length || !addresses.every(a => publicAddress(a.address))) throw new Error('address');
  return addresses.find(a => a.family === 4) || addresses[0];
}

function open(url, peer, signal, request) {
  return new Promise((resolve, reject) => {
    // Keep the original hostname for TLS and Host, pin the vetted DNS result.
    const req = request(url, {
      agent: false,
      signal,
      headers: { Accept: 'image/jpeg,image/png,image/webp,application/json', 'Cache-Control': 'no-cache' },
      lookup(_name, options, done) {
        if (options.all) done(null, [peer]);
        else done(null, peer.address, peer.family);
      }
    }, resolve);
    req.on('error', reject);
  });
}

async function body(response, limit) {
  if (Number(response.headers['content-length']) > limit) throw new Error('size');
  const chunks = [];
  let size = 0;
  for await (const chunk of response) {
    size += chunk.length;
    if (size > limit) throw new Error('size');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function imageType(bytes) {
  if (bytes.length < 12) return '';
  if (bytes.readUIntBE(0, 3) === 0xffd8ff) return 'image/jpeg';
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

async function download(endpoint, signal, resolve, request) {
  let url = parseUrl(endpoint);
  let readJson = false;
  for (let step = 0; step < 5; step++) {
    const peer = await resolvePublic(url, resolve);
    signal.throwIfAborted();
    const response = await open(url, peer, signal, request);
    try {
      if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
        url = parseUrl(response.headers.location, url);
        continue;
      }
      if (response.statusCode !== 200) throw new Error('network');
      const mime = (response.headers['content-type'] || '').split(';')[0].toLowerCase().trim();
      if (!readJson && mime === 'application/json') {
        const value = JSON.parse((await body(response, JSON_BYTES)).toString('utf8'));
        const data = Array.isArray(value?.data) ? value.data[0] : value?.data;
        const next = value?.url || value?.imgurl || data?.url || data?.imgurl || data;
        url = parseUrl(next, url);
        readJson = true;
        continue;
      }
      const bytes = await body(response, MAX_BYTES);
      const type = imageType(bytes);
      if (!type || (mime && mime !== type && mime !== 'application/octet-stream')) throw new Error('format');
      return { type, base64: bytes.toString('base64') };
    } finally {
      response.destroy();
    }
  }
  throw new Error('redirect');
}

// The endpoint can contain private query parameters. The console bridge only
// carries an opaque revision. Do not propagate exceptions that include URLs.
module.exports = function createImageLoader({ resolve = lookup, request = get, timeout = 15000 } = {}) {
  let active;
  return async function remoteWallpaper(wc, args) {
    const id = args?.id;
    if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id)) return null;
    if (args.cancel) {
      if (active?.id === id && active.owner === wc) active.abort();
      return null;
    }
    const controller = new AbortController();
    const job = { id, owner: wc, abort: () => controller.abort() };
    let timer;
    try {
      // Never accept a URL from arbitrary bridge arguments.
      const raw = await wc.executeJavaScript("localStorage.getItem('" + KEY + "')");
      const config = JSON.parse(raw);
      if (config?.id !== id || wc.isDestroyed() || active?.id === id) return null;
      active?.abort();
      active = job;
      wc.once('destroyed', job.abort);
      timer = setTimeout(job.abort, timeout);
      return await Promise.race([
        download(config.url, controller.signal, resolve, request),
        new Promise((_, reject) => controller.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }))
      ]);
    } catch (error) {
      const reason = error?.message;
      return { error: controller.signal.aborted ? 'timeout' :
        ['address', 'redirect', 'size', 'format'].includes(reason) ? reason : 'network' };
    } finally {
      clearTimeout(timer);
      wc.removeListener('destroyed', job.abort);
      if (active === job) active = null;
    }
  };
};
