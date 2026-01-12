import NormalFeed from '@/components/NormalFeed'
import { useFeed } from '@/providers/FeedProvider'
import { useFollowList } from '@/providers/FollowListProvider'
import { useNostr } from '@/providers/NostrProvider'
import { useSpells } from '@/providers/SpellsProvider'
import { TFeedSubRequest, TSpell } from '@/types'
import { Event, Filter } from 'nostr-tools'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * Evaluates a relative timestamp string (e.g., "7d", "24h", "now") to a Unix timestamp.
 */
function evaluateTimestamp(value: string): number {
  const now = Math.floor(Date.now() / 1000)

  if (value.toLowerCase() === 'now') {
    return now
  }

  // Try to parse as absolute timestamp
  const absolute = parseInt(value, 10)
  if (!isNaN(absolute) && value === absolute.toString()) {
    return absolute
  }

  // Parse relative timestamp
  const match = value.match(/^(\d+)(s|m|h|d|w|mo|y)$/i)
  if (!match) {
    return now
  }

  const amount = parseInt(match[1], 10)
  const unit = match[2].toLowerCase()

  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 60 * 60,
    d: 60 * 60 * 24,
    w: 60 * 60 * 24 * 7,
    mo: 60 * 60 * 24 * 30,
    y: 60 * 60 * 24 * 365
  }

  return now - amount * (multipliers[unit] || 0)
}

/**
 * Resolves aliases ($me, $contacts) in a list of values.
 */
function resolveAliases(
  values: string[],
  myPubkey: string,
  contacts: string[]
): string[] {
  const resolved: string[] = []

  for (const value of values) {
    const lower = value.toLowerCase()
    if (lower === '$me') {
      resolved.push(myPubkey)
    } else if (lower === '$contacts') {
      resolved.push(...contacts)
    } else {
      resolved.push(value)
    }
  }

  return [...new Set(resolved)] // Deduplicate
}

/**
 * Parses a spell event into a NIP-01 filter and relay URLs.
 */
function parseSpellToFilter(
  spell: TSpell,
  myPubkey: string,
  contacts: string[]
): { filter: Omit<Filter, 'since' | 'until'>; relayUrls: string[] } {
  const event = spell.event
  const filter: Filter = {}
  let relayUrls: string[] = []

  for (const tag of event.tags) {
    const [tagName, ...tagValues] = tag

    switch (tagName) {
      case 'k':
        // Kind filter: ["k", "1"]
        if (tagValues[0]) {
          const kind = parseInt(tagValues[0], 10)
          if (!isNaN(kind)) {
            filter.kinds = filter.kinds || []
            if (!filter.kinds.includes(kind)) {
              filter.kinds.push(kind)
            }
          }
        }
        break

      case 'authors':
        // Authors filter: ["authors", "pubkey1", "$me", "$contacts"]
        filter.authors = resolveAliases(tagValues, myPubkey, contacts)
        break

      case 'tag':
        // Generic tag filter: ["tag", "t", "bitcoin", "nostr"]
        if (tagValues.length >= 2) {
          const tagLetter = tagValues[0]
          const tagFilterValues = tagValues.slice(1)
          const filterKey = `#${tagLetter}` as keyof Filter

          // Resolve aliases for p and P tags
          if (tagLetter === 'p' || tagLetter === 'P') {
            ;(filter as Record<string, string[]>)[filterKey] = resolveAliases(
              tagFilterValues,
              myPubkey,
              contacts
            )
          } else {
            ;(filter as Record<string, string[]>)[filterKey] = tagFilterValues
          }
        }
        break

      case 'limit':
        // Limit filter: ["limit", "100"]
        if (tagValues[0]) {
          const limit = parseInt(tagValues[0], 10)
          if (!isNaN(limit)) {
            filter.limit = limit
          }
        }
        break

      case 'search':
        // Search filter: ["search", "query"]
        if (tagValues[0]) {
          filter.search = tagValues[0]
        }
        break

      case 'since':
        // Since filter: ["since", "7d"] or ["since", "1704067200"]
        if (tagValues[0]) {
          filter.since = evaluateTimestamp(tagValues[0])
        }
        break

      case 'until':
        // Until filter: ["until", "now"] or ["until", "1704153600"]
        if (tagValues[0]) {
          filter.until = evaluateTimestamp(tagValues[0])
        }
        break

      case 'relays':
        // Relay URLs: ["relays", "wss://relay1.com", "wss://relay2.com"]
        relayUrls = tagValues.filter((url) => url.startsWith('wss://') || url.startsWith('ws://'))
        break
    }
  }

  // Remove since/until from the returned filter since NormalFeed handles pagination
  const { since, until, ...filterWithoutTime } = filter

  return { filter: filterWithoutTime, relayUrls }
}

export default function SpellFeed() {
  const { t } = useTranslation()
  const { pubkey } = useNostr()
  const { feedInfo } = useFeed()
  const { getSpellById } = useSpells()
  const { followingSet } = useFollowList()
  const [subRequests, setSubRequests] = useState<TFeedSubRequest[]>([])
  const initializedRef = useRef(false)
  const spellIdRef = useRef<string | null>(null)

  const spell = useMemo(() => {
    if (feedInfo?.feedType === 'spell' && feedInfo.id) {
      return getSpellById(feedInfo.id)
    }
    return undefined
  }, [feedInfo, getSpellById])

  const contacts = useMemo(() => Array.from(followingSet), [followingSet])

  useEffect(() => {
    // Reset if spell changed
    if (spellIdRef.current !== spell?.id) {
      initializedRef.current = false
      spellIdRef.current = spell?.id ?? null
    }

    if (initializedRef.current) return

    async function init() {
      if (!pubkey || !spell) {
        setSubRequests([])
        return
      }

      initializedRef.current = true

      const { filter, relayUrls } = parseSpellToFilter(spell, pubkey, contacts)

      // Build the subscription request
      // If no relay URLs specified, let the client determine them based on the filter
      setSubRequests([{ urls: relayUrls, filter }])
    }

    init()
  }, [pubkey, spell, contacts])

  if (!spell) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] px-6 text-center">
        <p className="text-muted-foreground">{t('Spell not found')}</p>
      </div>
    )
  }

  return <NormalFeed subRequests={subRequests} isMainFeed />
}
