const axios = require('axios');

// Coinbase's public spot endpoint: no key needed.
const coinbase = axios.create({ baseURL: 'https://api.coinbase.com/v2', timeout: 10000 });

const SUPPORTED = ['BTC', 'ETH', 'SOL'];
const CACHE_MS = 15 * 1000;
const cache = new Map(); // asset -> { price, at }

/**
 * Current USD spot price for a supported asset, cached for 15s.
 * @param {string} asset  BTC | ETH | SOL
 */
async function getSpot(asset) {
  const a = String(asset).toUpperCase();
  if (!SUPPORTED.includes(a)) {
    const err = new Error(`asset must be one of ${SUPPORTED.join(', ')}`);
    err.status = 400;
    throw err;
  }
  const hit = cache.get(a);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit;

  const res = await coinbase.get(`/prices/${a}-USD/spot`);
  const price = parseFloat(res.data?.data?.amount);
  if (!(price > 0)) throw new Error(`No spot price returned for ${a}`);
  const entry = { asset: a, price, at: Date.now() };
  cache.set(a, entry);
  return entry;
}

module.exports = { getSpot, SUPPORTED };
