const axios = require('axios');

const GAMMA_BASE = 'https://gamma-api.polymarket.com';
const CLOB_BASE = 'https://clob.polymarket.com';

// Build shared Axios instances
const gammaClient = axios.create({
  baseURL: GAMMA_BASE,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

const clobClient = axios.create({
  baseURL: CLOB_BASE,
  timeout: 15000,
  headers: { 'Content-Type': 'application/json' },
});

// Attach API key if provided
function attachApiKey(client) {
  client.interceptors.request.use((config) => {
    if (process.env.POLYMARKET_API_KEY) {
      config.headers['Authorization'] = `Bearer ${process.env.POLYMARKET_API_KEY}`;
    }
    return config;
  });
}
attachApiKey(gammaClient);
attachApiKey(clobClient);

// Response/error interceptor for logging
function attachErrorHandler(client, name) {
  client.interceptors.response.use(
    (res) => res,
    (err) => {
      const status = err.response?.status;
      const msg = err.response?.data?.message || err.message;
      console.error(`[${name}] ${status || 'Network'} Error: ${msg}`);
      return Promise.reject(err);
    }
  );
}
attachErrorHandler(gammaClient, 'GammaAPI');
attachErrorHandler(clobClient, 'CLOBAPI');

// ─── Gamma API helpers ───────────────────────────────────────────────────────

/**
 * Fetch a paginated list of markets from the Gamma API.
 * @param {object} params  Query params: limit, offset, active, closed, tag, etc.
 */
async function getMarkets(params = {}) {
  const defaults = { limit: 50, offset: 0, active: true };
  const merged = { ...defaults, ...params };
  const response = await gammaClient.get('/markets', { params: merged });
  return response.data;
}

/**
 * Fetch a single market by its condition ID from the Gamma API.
 * @param {string} conditionId
 */
async function getMarketById(conditionId) {
  const response = await gammaClient.get(`/markets/${conditionId}`);
  return response.data;
}

/**
 * Fetch events (grouped markets) from the Gamma API.
 * @param {object} params
 */
async function getEvents(params = {}) {
  const defaults = { limit: 20, offset: 0, active: true };
  const merged = { ...defaults, ...params };
  const response = await gammaClient.get('/events', { params: merged });
  return response.data;
}

/**
 * Fetch a single event by slug or ID.
 * @param {string} eventId
 */
async function getEventById(eventId) {
  const response = await gammaClient.get(`/events/${eventId}`);
  return response.data;
}

// ─── CLOB API helpers ────────────────────────────────────────────────────────

/**
 * Fetch the order book for a given token (condition + outcome).
 * @param {string} tokenId  The CLOB token ID.
 */
async function getOrderBook(tokenId) {
  const response = await clobClient.get('/book', { params: { token_id: tokenId } });
  return response.data;
}

/**
 * Fetch recent trades for a token.
 * @param {string} tokenId
 * @param {number} limit
 */
async function getTrades(tokenId, limit = 50) {
  const response = await clobClient.get('/trades', {
    params: { token_id: tokenId, limit },
  });
  return response.data;
}

/**
 * Place a limit order via the CLOB API.
 * NOTE: Requires a valid POLYMARKET_API_KEY / signed credentials in production.
 *
 * @param {object} orderPayload
 * @param {string} orderPayload.token_id       CLOB token ID
 * @param {string} orderPayload.side           'BUY' | 'SELL'
 * @param {number} orderPayload.price          0–1 (e.g. 0.65)
 * @param {number} orderPayload.size           Number of shares
 * @param {string} [orderPayload.order_type]   'GTC' | 'FOK' | 'GTD'
 */
async function placeOrder(orderPayload) {
  const payload = {
    order_type: 'GTC',
    ...orderPayload,
  };
  const response = await clobClient.post('/order', payload);
  return response.data;
}

/**
 * Cancel an open order by its CLOB order ID.
 * @param {string} clobOrderId
 */
async function cancelOrder(clobOrderId) {
  const response = await clobClient.delete(`/order/${clobOrderId}`);
  return response.data;
}

/**
 * Fetch the last trade price for a given token.
 * @param {string} tokenId
 */
async function getMidPrice(tokenId) {
  const response = await clobClient.get('/last-trade-price', { params: { token_id: tokenId } });
  return response.data;
}

/**
 * Fetch open positions / fills for the authenticated user.
 */
async function getPositions() {
  const response = await clobClient.get('/positions');
  return response.data;
}

module.exports = {
  // Gamma
  getMarkets,
  getMarketById,
  getEvents,
  getEventById,
  // CLOB
  getOrderBook,
  getTrades,
  placeOrder,
  cancelOrder,
  getMidPrice,
  getPositions,
};
