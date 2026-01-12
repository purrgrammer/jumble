import { ExtendedKind } from '@/constants'
import { getDefaultRelayUrls } from '@/lib/relay'
import { tagNameEquals } from '@/lib/tag'
import client from '@/services/client.service'
import indexedDb from '@/services/indexed-db.service'
import { TSpell } from '@/types'
import { Event } from 'nostr-tools'
import { createContext, useContext, useEffect, useState } from 'react'
import { useNostr } from './NostrProvider'

type TSpellsContext = {
  spells: TSpell[]
  isLoading: boolean
  getSpellById: (id: string) => TSpell | undefined
}

const SpellsContext = createContext<TSpellsContext | undefined>(undefined)

export const useSpells = () => {
  const context = useContext(SpellsContext)
  if (!context) {
    throw new Error('useSpells must be used within a SpellsProvider')
  }
  return context
}

function parseSpellFromEvent(event: Event): TSpell {
  const nameTag = event.tags.find(tagNameEquals('name'))
  const name = nameTag?.[1] || 'Unnamed Spell'
  const description = event.content || ''

  return {
    id: event.id,
    name,
    description,
    event
  }
}

export function SpellsProvider({ children }: { children: React.ReactNode }) {
  const { pubkey, relayList } = useNostr()
  const [spells, setSpells] = useState<TSpell[]>([])
  const [isLoading, setIsLoading] = useState(false)

  useEffect(() => {
    if (!pubkey) {
      setSpells([])
      return
    }

    const init = async () => {
      setIsLoading(true)

      // First, try to load from IndexedDB cache
      const cachedEvents = await indexedDb.getEvents({
        kinds: [ExtendedKind.SPELL],
        authors: [pubkey],
        limit: 100
      })
      if (cachedEvents.length > 0) {
        const cachedSpells = cachedEvents
          .map(({ event }) => parseSpellFromEvent(event))
          .sort((a, b) => b.event.created_at - a.event.created_at)
        setSpells(cachedSpells)
      }

      // Then fetch from relays
      const relayUrls = (relayList?.write ?? []).concat(getDefaultRelayUrls()).slice(0, 5)
      const events = await client.fetchEvents(relayUrls, {
        kinds: [ExtendedKind.SPELL],
        authors: [pubkey]
      })

      if (events.length > 0) {
        // Cache in IndexedDB
        await indexedDb.putEvents(events.map((event) => ({ event, relays: relayUrls })))

        // Parse and set spells
        const fetchedSpells = events
          .map((event) => parseSpellFromEvent(event))
          .sort((a, b) => b.event.created_at - a.event.created_at)
        setSpells(fetchedSpells)
      }

      setIsLoading(false)
    }

    init()
  }, [pubkey, relayList])

  const getSpellById = (id: string) => {
    return spells.find((spell) => spell.id === id)
  }

  return (
    <SpellsContext.Provider
      value={{
        spells,
        isLoading,
        getSpellById
      }}
    >
      {children}
    </SpellsContext.Provider>
  )
}
