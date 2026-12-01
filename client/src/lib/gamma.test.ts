import { describe, expect, it } from 'vitest'
import { isHedgeEvent, marketsFromSearch, normalizeMarket, parseBarrierLeg, parseJsonArray, toBarrierEvent } from './gamma'

// Fixtures follow the shapes Gamma returns (array fields arrive as JSON strings).
const market = (o: Record<string, unknown>) => ({
  id: '1',
  question: 'Q?',
  volume: '1000',
  liquidity: '500',
  outcomes: '["Yes", "No"]',
  outcomePrices: '["0.4", "0.6"]',
  clobTokenIds: '["111", "222"]',
  closed: false,
  active: true,
  ...o,
})

describe('parseJsonArray', () => {
  it('parses JSON-string arrays and passes real arrays through', () => {
    expect(parseJsonArray('["0.4", "0.6"]')).toEqual(['0.4', '0.6'])
    expect(parseJsonArray(['a'])).toEqual(['a'])
  })

  it('returns undefined for anything else', () => {
    expect(parseJsonArray('not json')).toBeUndefined()
    expect(parseJsonArray('{"a":1}')).toBeUndefined()
    expect(parseJsonArray(undefined)).toBeUndefined()
  })
})

describe('normalizeMarket', () => {
  it('turns string fields into numbers and arrays', () => {
    const m = normalizeMarket(market({}))
    expect(m.volume).toBe(1000)
    expect(m.liquidity).toBe(500)
    expect(m.outcomePrices).toEqual(['0.4', '0.6'])
    expect(m.clobTokenIds).toEqual(['111', '222'])
    expect(m.outcomes).toEqual(['Yes', 'No'])
  })

  it('defaults missing numbers to 0', () => {
    expect(normalizeMarket(market({ volume: undefined })).volume).toBe(0)
  })
})

describe('marketsFromSearch', () => {
  const nominee = {
    id: '30829',
    title: 'Democratic Presidential Nominee 2028',
    negRisk: true,
    closed: false,
    markets: [
      market({ id: 'n', question: 'Will Gavin Newsom win the 2028 Democratic presidential nomination?', volume: '900' }),
      market({ id: 'a', question: 'Will Alexandria Ocasio-Cortez win the 2028 Democratic presidential nomination?', volume: '950' }),
      market({ id: 'x', question: 'Will Someone Else win the 2028 Democratic presidential nomination?', closed: true }),
    ],
  }
  const election = {
    id: '31552',
    title: 'Presidential Election Winner 2028',
    negRisk: true,
    markets: [
      market({ id: 'e1', question: 'Will Gavin Newsom win the 2028 US Presidential Election?', volume: '5000' }),
      market({ id: 'e2', question: 'Will JD Vance win the 2028 US Presidential Election?', volume: '8000' }),
    ],
  }

  it('picks the matching market out of a big event', () => {
    const ids = marketsFromSearch([nominee, election], 'newsom').map((m) => m.id)
    expect(ids).toEqual(['e1', 'n']) // by volume, and not JD Vance
  })

  it('matches words in the event title too', () => {
    expect(marketsFromSearch([nominee], 'democratic nominee').map((m) => m.id).sort()).toEqual(['a', 'n'])
  })

  it('requires every word and ignores case', () => {
    expect(marketsFromSearch([nominee, election], 'NEWSOM election').map((m) => m.id)).toEqual(['e1'])
  })

  it('skips closed markets and closed events', () => {
    expect(marketsFromSearch([nominee], 'someone')).toEqual([])
    expect(marketsFromSearch([{ ...election, closed: true }], 'vance')).toEqual([])
  })

  it('tags each market with its event for one-winner grouping', () => {
    const [m] = marketsFromSearch([nominee], 'newsom')
    expect(m.events).toEqual([{ id: '30829', title: 'Democratic Presidential Nominee 2028', negRisk: true }])
    expect(m.clobTokenIds).toEqual(['111', '222'])
  })

  it('lists a market once even if two events contain it, and respects the limit', () => {
    const dup = { ...election, id: 'other', markets: [election.markets[0]] }
    expect(marketsFromSearch([election, dup], 'newsom').map((m) => m.id)).toEqual(['e1'])
    expect(marketsFromSearch([nominee, election], 'win', 2)).toHaveLength(2)
  })
})

describe('parseBarrierLeg', () => {
  const leg = (o: Record<string, unknown>) =>
    parseBarrierLeg(market({ id: '9', conditionId: '0xc', bestBid: 0.25, bestAsk: 0.26, ...o }))

  it('reads direction and strike from the group label', () => {
    expect(leg({ groupItemTitle: '↓ 56,000', question: 'Will Bitcoin dip to $56,000 November 30-December 6?' })).toMatchObject({
      direction: 'down',
      strike: 56000,
      yesTokenId: '111',
      noTokenId: '222',
    })
    expect(leg({ groupItemTitle: '↑ 74,000' })).toMatchObject({ direction: 'up', strike: 74000 })
  })

  it('falls back to the question text', () => {
    expect(leg({ question: 'Will Ethereum dip to $1,500 by December 31, 2026?' })).toMatchObject({ direction: 'down', strike: 1500 })
    expect(leg({ question: 'Will Solana reach $72.5 in December?' })).toMatchObject({ direction: 'up', strike: 72.5 })
  })

  it('uses the bid/ask midpoint when the spread is tight, the listed price when wide', () => {
    expect(leg({ groupItemTitle: '↓ 56,000' })!.yesPrice).toBe(0.255)
    expect(leg({ groupItemTitle: '↓ 56,000', bestBid: 0.1, bestAsk: 0.5 })!.yesPrice).toBe(0.4)
  })

  it('rejects markets it cannot read', () => {
    expect(leg({ question: 'Will it rain?', groupItemTitle: '' })).toBeNull()
    expect(leg({ question: 'Will Bitcoin dip?', groupItemTitle: '↓' })).toBeNull()
  })
})

describe('hedge events', () => {
  const now = Date.parse('2026-12-01T00:00:00Z')
  const event = (o: Record<string, unknown>) => ({
    id: '1482303',
    slug: 's',
    title: 'What price will Bitcoin hit November 30-December 6?',
    endDate: '2026-12-07T05:00:00Z',
    closed: false,
    ...o,
  })

  it('accepts only open "What price will <asset> hit" events for that asset', () => {
    expect(isHedgeEvent(event({}), 'BTC', now)).toBe(true)
    expect(isHedgeEvent(event({}), 'ETH', now)).toBe(false)
    expect(isHedgeEvent(event({ title: 'What price will ETH/BTC hit November 30-December 6?' }), 'ETH', now)).toBe(false)
    expect(isHedgeEvent(event({ title: 'What will the Bitcoin Volatility Index hit in 2026?' }), 'BTC', now)).toBe(false)
    expect(isHedgeEvent(event({ closed: true }), 'BTC', now)).toBe(false)
  })

  it('skips events within an hour of expiry', () => {
    expect(isHedgeEvent(event({ endDate: '2026-12-01T00:30:00Z' }), 'BTC', now)).toBe(false)
    expect(isHedgeEvent(event({ endDate: '2026-12-01T02:00:00Z' }), 'BTC', now)).toBe(true)
  })

  it('builds a ladder of open legs, highest strike first', () => {
    const e = toBarrierEvent(
      event({
        markets: [
          market({ id: 'd', groupItemTitle: '↓ 56,000' }),
          market({ id: 'u', groupItemTitle: '↑ 74,000' }),
          market({ id: 'hit', groupItemTitle: '↓ 58,000', closed: true }), // already touched
          market({ id: 'junk', question: 'Unrelated?', groupItemTitle: '' }),
        ],
      })
    )
    expect(e!.legs.map((l) => l.marketId)).toEqual(['u', 'd'])
  })

  it('returns null when nothing in the event is tradable', () => {
    expect(toBarrierEvent(event({ markets: [market({ groupItemTitle: '↓ 1', closed: true })] }))).toBeNull()
  })
})
