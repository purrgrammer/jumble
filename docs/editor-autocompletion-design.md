# Editor with Profile Autocompletion - Design Document

## Executive Summary

This document outlines the architecture and implementation strategy for building a rich text editor with autocompletion support for user profiles and emoji. The design emphasizes modularity, performance, and extensibility while maintaining a clean separation of concerns.

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Core Dependencies](#core-dependencies)
3. [Component Architecture](#component-architecture)
4. [Data Flow](#data-flow)
5. [API Contracts](#api-contracts)
6. [Implementation Details](#implementation-details)
7. [Performance Considerations](#performance-considerations)
8. [Extensibility](#extensibility)
9. [Testing Strategy](#testing-strategy)
10. [Migration Path](#migration-path)

---

## Architecture Overview

### System Diagram

```
┌─────────────────────────────────────────────────────────────┐
│                        Editor Component                      │
│  ┌───────────────────────────────────────────────────────┐  │
│  │              Rich Text Editor Core                    │  │
│  │              (TipTap/ProseMirror)                     │  │
│  └───────────────────────────────────────────────────────┘  │
│                           │                                  │
│          ┌────────────────┴────────────────┐                │
│          │                                  │                │
│  ┌───────▼────────┐              ┌─────────▼────────┐       │
│  │   Mention      │              │     Emoji        │       │
│  │   Extension    │              │   Extension      │       │
│  └───────┬────────┘              └─────────┬────────┘       │
│          │                                  │                │
└──────────┼──────────────────────────────────┼────────────────┘
           │                                  │
           │                                  │
    ┌──────▼──────┐                    ┌─────▼──────┐
    │  Suggestion │                    │  Suggestion │
    │   Provider  │                    │   Provider  │
    └──────┬──────┘                    └─────┬──────┘
           │                                  │
           │                                  │
    ┌──────▼──────────┐              ┌───────▼────────┐
    │   Profile       │              │     Emoji      │
    │   Search        │              │     Search     │
    │   Service       │              │     Service    │
    └──────┬──────────┘              └───────┬────────┘
           │                                  │
           │                                  │
    ┌──────▼──────────┐              ┌───────▼────────┐
    │   Profile       │              │     Emoji      │
    │   Index         │              │     Index      │
    │ (FlexSearch)    │              │  (FlexSearch)  │
    └──────┬──────────┘              └───────┬────────┘
           │                                  │
           │                                  │
    ┌──────▼──────────┐              ┌───────▼────────┐
    │   Profile       │              │     Emoji      │
    │   Data Store    │              │   Data Store   │
    │ (IndexedDB/API) │              │   (Static)     │
    └─────────────────┘              └────────────────┘
```

### Design Principles

1. **Separation of Concerns**: Editor, search, and UI rendering are independent modules
2. **Pluggable Architecture**: Support multiple suggestion types through a common interface
3. **Performance First**: Lazy loading, efficient indexing, and minimal re-renders
4. **Framework Agnostic**: Core logic independent of UI framework (React, Vue, etc.)
5. **Accessibility**: Keyboard navigation, screen reader support, ARIA labels
6. **Progressive Enhancement**: Works without JavaScript, enhanced with it

---

## Core Dependencies

### 1. Editor Framework

**Recommended: TipTap v2.x**

```json
{
  "@tiptap/core": "^2.x",
  "@tiptap/pm": "^2.x",
  "@tiptap/extension-mention": "^2.x",
  "@tiptap/suggestion": "^2.x"
}
```

**Rationale:**
- Built on ProseMirror (battle-tested, extensible)
- Rich plugin ecosystem
- Framework adapters (React, Vue, Svelte)
- Built-in suggestion system
- Active maintenance and community

**Alternatives:**
- **Draft.js**: More opinionated, React-only, less active maintenance
- **Slate**: More low-level, requires more boilerplate
- **Quill**: Limited extensibility for complex suggestions
- **ProseMirror**: Direct use requires significant boilerplate

### 2. Full-Text Search Engine

**Recommended: FlexSearch v0.7.x**

```json
{
  "flexsearch": "^0.7.0"
}
```

**Rationale:**
- Fast in-memory full-text search
- Small bundle size (~6KB gzipped)
- Tokenization strategies (forward, full, strict)
- Async API support
- No external dependencies

**Alternatives:**
- **Fuse.js**: Fuzzy search, but slower for large datasets
- **Lunr.js**: Good, but larger bundle and slower indexing
- **MiniSearch**: Good alternative, similar performance
- **Backend Search**: Higher latency, network dependency

### 3. Popup Positioning

**Recommended: Floating UI (formerly Popper.js)**

```json
{
  "@floating-ui/dom": "^1.x"
}
```

**Rationale:**
- Industry standard for tooltip/popup positioning
- Handles edge detection, overflow, flipping
- Small bundle size
- Framework agnostic core

**Alternatives:**
- **Tippy.js**: Built on Floating UI, adds convenience features
- **Popper.js v2**: Predecessor to Floating UI
- **Custom CSS**: Difficult to handle edge cases

### 4. Data Persistence (Optional)

**Recommended: IndexedDB with Dexie.js**

```json
{
  "dexie": "^3.x"
}
```

**Rationale:**
- Large storage capacity (50MB+)
- Async API
- Structured queries
- Works offline
- Dexie provides better DX than raw IndexedDB

---

## Component Architecture

### Layer 1: Core Services (Framework Agnostic)

#### ProfileSearchService

**Responsibilities:**
- Index profile data for fast lookup
- Provide search API with query string
- Handle data updates and cache invalidation
- Support batch operations

**Interface:**
```typescript
interface Profile {
  id: string
  displayName?: string
  username?: string
  handle?: string
  avatarUrl?: string
  verified?: boolean
  metadata?: Record<string, any>
}

interface SearchOptions {
  limit?: number
  offset?: number
  fuzzy?: boolean
  fields?: string[]
}

interface SearchResult {
  items: Profile[]
  total: number
  hasMore: boolean
}

class ProfileSearchService {
  // Initialize with profiles
  constructor(profiles?: Profile[])

  // Index operations
  addProfile(profile: Profile): Promise<void>
  addProfiles(profiles: Profile[]): Promise<void>
  updateProfile(id: string, profile: Partial<Profile>): Promise<void>
  removeProfile(id: string): Promise<void>
  clear(): Promise<void>

  // Search operations
  search(query: string, options?: SearchOptions): Promise<SearchResult>
  getById(id: string): Promise<Profile | null>

  // Lifecycle
  destroy(): void
}
```

**Implementation Strategy:**

```typescript
class ProfileSearchService {
  private index: FlexSearch.Index
  private profiles: Map<string, Profile>

  constructor(profiles: Profile[] = []) {
    this.profiles = new Map()
    this.index = new FlexSearch.Index({
      tokenize: 'forward',
      cache: true,
      resolution: 9,
      context: {
        depth: 2,
        resolution: 3
      }
    })

    if (profiles.length) {
      this.addProfiles(profiles)
    }
  }

  async addProfile(profile: Profile): Promise<void> {
    this.profiles.set(profile.id, profile)

    // Create searchable text from multiple fields
    const searchText = [
      profile.displayName,
      profile.username,
      profile.handle
    ]
      .filter(Boolean)
      .join(' ')

    await this.index.addAsync(profile.id, searchText)
  }

  async search(
    query: string,
    options: SearchOptions = {}
  ): Promise<SearchResult> {
    const {
      limit = 10,
      offset = 0
    } = options

    if (!query.trim()) {
      // Return recent or popular profiles
      const items = Array.from(this.profiles.values())
        .slice(offset, offset + limit)
      return {
        items,
        total: this.profiles.size,
        hasMore: offset + limit < this.profiles.size
      }
    }

    // Search index
    const ids = await this.index.searchAsync(query, {
      limit: limit + offset
    })

    // Map IDs to profiles
    const items = (ids as string[])
      .slice(offset, offset + limit)
      .map(id => this.profiles.get(id))
      .filter(Boolean) as Profile[]

    return {
      items,
      total: ids.length,
      hasMore: ids.length > offset + limit
    }
  }
}
```

#### EmojiSearchService

**Interface:**
```typescript
interface Emoji {
  id: string
  native?: string
  shortcode: string
  keywords?: string[]
  category?: string
  url?: string // For custom emoji
}

class EmojiSearchService {
  constructor(emojis: Emoji[])

  search(query: string, limit?: number): Promise<Emoji[]>
  getById(id: string): Emoji | null
  getFrequentlyUsed(limit?: number): Emoji[]
  recordUsage(id: string): void
}
```

### Layer 2: Editor Extensions

#### MentionExtension

**Responsibilities:**
- Register `@` trigger character
- Render mention nodes in editor
- Provide suggestion configuration
- Handle mention insertion/deletion

**Configuration:**
```typescript
interface MentionExtensionOptions {
  // Trigger configuration
  char?: string // Default: '@'
  allowSpaces?: boolean // Default: false
  startOfLine?: boolean // Default: false

  // Suggestion configuration
  suggestion: {
    items: (query: string) => Promise<any[]>
    render: () => SuggestionRenderer
    command?: (props: any) => void
  }

  // Rendering
  renderLabel?: (props: { node: any }) => string
  HTMLAttributes?: Record<string, any>
}
```

**Example Configuration:**
```typescript
import { Mention } from '@tiptap/extension-mention'

const mentionExtension = Mention.configure({
  char: '@',
  allowSpaces: false,

  suggestion: {
    items: async ({ query }) => {
      const result = await profileSearchService.search(query, {
        limit: 20
      })
      return result.items
    },

    render: () => {
      return {
        onStart: (props) => {
          // Create suggestion popup
        },
        onUpdate: (props) => {
          // Update suggestions based on query
        },
        onKeyDown: (props) => {
          // Handle keyboard navigation
        },
        onExit: () => {
          // Cleanup
        }
      }
    },

    command: ({ editor, range, props }) => {
      editor
        .chain()
        .focus()
        .insertContentAt(range, [
          {
            type: 'mention',
            attrs: props
          },
          {
            type: 'text',
            text: ' '
          }
        ])
        .run()
    }
  },

  renderLabel({ node }) {
    return `@${node.attrs.username || node.attrs.id}`
  }
})
```

#### EmojiExtension

Similar structure to MentionExtension, but for emoji with `:` trigger.

### Layer 3: UI Components (Framework Specific)

#### SuggestionPopup (React Example)

**Responsibilities:**
- Render suggestion list
- Handle keyboard navigation
- Handle mouse/touch interaction
- Manage selection state
- Handle loading/error states

**Interface:**
```typescript
interface SuggestionPopupProps<T> {
  items: T[]
  command: (item: T) => void
  query: string
  loading?: boolean
  error?: Error | null
  renderItem: (item: T, selected: boolean) => ReactNode
  onClose?: () => void
}

interface SuggestionPopupHandle {
  onKeyDown: (event: KeyboardEvent) => boolean
}
```

**Implementation:**
```typescript
const SuggestionPopup = forwardRef<
  SuggestionPopupHandle,
  SuggestionPopupProps<Profile>
>(({ items, command, renderItem, onClose }, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0)
  const listRef = useRef<HTMLDivElement>(null)

  // Keyboard navigation
  useImperativeHandle(ref, () => ({
    onKeyDown: (event: KeyboardEvent) => {
      if (event.key === 'ArrowUp') {
        setSelectedIndex(prev =>
          (prev + items.length - 1) % items.length
        )
        return true
      }

      if (event.key === 'ArrowDown') {
        setSelectedIndex(prev =>
          (prev + 1) % items.length
        )
        return true
      }

      if (event.key === 'Enter') {
        if (items[selectedIndex]) {
          command(items[selectedIndex])
        }
        return true
      }

      if (event.key === 'Escape') {
        onClose?.()
        return true
      }

      return false
    }
  }))

  // Scroll selected item into view
  useEffect(() => {
    const selectedElement = listRef.current?.children[selectedIndex]
    if (selectedElement) {
      selectedElement.scrollIntoView({
        block: 'nearest'
      })
    }
  }, [selectedIndex])

  return (
    <div
      ref={listRef}
      role="listbox"
      className="suggestion-popup"
    >
      {items.map((item, index) => (
        <div
          key={item.id}
          role="option"
          aria-selected={index === selectedIndex}
          onClick={() => command(item)}
          onMouseEnter={() => setSelectedIndex(index)}
        >
          {renderItem(item, index === selectedIndex)}
        </div>
      ))}
    </div>
  )
})
```

#### ProfileSuggestionItem

**Component:**
```typescript
interface ProfileSuggestionItemProps {
  profile: Profile
  selected: boolean
}

function ProfileSuggestionItem({
  profile,
  selected
}: ProfileSuggestionItemProps) {
  return (
    <div className={cn(
      'profile-suggestion-item',
      selected && 'selected'
    )}>
      <img
        src={profile.avatarUrl}
        alt={profile.displayName}
        className="avatar"
      />
      <div className="profile-info">
        <div className="display-name">
          {profile.displayName}
          {profile.verified && <VerifiedBadge />}
        </div>
        <div className="handle">
          @{profile.username}
        </div>
      </div>
    </div>
  )
}
```

### Layer 4: Integration Layer

#### Editor Component

**Responsibilities:**
- Initialize TipTap editor
- Register extensions
- Handle editor lifecycle
- Expose editor API

**Interface:**
```typescript
interface EditorProps {
  initialContent?: string | JSONContent
  placeholder?: string
  onUpdate?: (content: JSONContent) => void
  extensions?: Extension[]
  profileSearchService: ProfileSearchService
  emojiSearchService?: EmojiSearchService
}

interface EditorHandle {
  getContent: () => JSONContent
  setContent: (content: JSONContent | string) => void
  focus: () => void
  clear: () => void
  insertMention: (profile: Profile) => void
  insertEmoji: (emoji: Emoji) => void
}
```

**Implementation:**
```typescript
const Editor = forwardRef<EditorHandle, EditorProps>(({
  initialContent,
  placeholder,
  onUpdate,
  extensions = [],
  profileSearchService,
  emojiSearchService
}, ref) => {
  const editor = useEditor({
    extensions: [
      // Core extensions
      Document,
      Paragraph,
      Text,
      History,
      Placeholder.configure({
        placeholder
      }),

      // Mention extension
      Mention.configure({
        suggestion: mentionSuggestion(profileSearchService)
      }),

      // Emoji extension (if service provided)
      ...(emojiSearchService ? [
        Emoji.configure({
          suggestion: emojiSuggestion(emojiSearchService)
        })
      ] : []),

      // Custom extensions
      ...extensions
    ],

    content: initialContent,

    onUpdate: ({ editor }) => {
      onUpdate?.(editor.getJSON())
    }
  })

  // Expose API
  useImperativeHandle(ref, () => ({
    getContent: () => editor?.getJSON() ?? {},
    setContent: (content) => editor?.commands.setContent(content),
    focus: () => editor?.commands.focus(),
    clear: () => editor?.commands.clearContent(),
    insertMention: (profile) => {
      editor?.chain()
        .focus()
        .insertContent({
          type: 'mention',
          attrs: {
            id: profile.id,
            username: profile.username
          }
        })
        .insertContent(' ')
        .run()
    },
    insertEmoji: (emoji) => {
      editor?.chain()
        .focus()
        .insertContent(emoji.native || emoji.shortcode)
        .insertContent(' ')
        .run()
    }
  }), [editor])

  if (!editor) return null

  return <EditorContent editor={editor} />
})
```

---

## Data Flow

### Mention Flow

```
1. User types '@' character
   └─> TipTap detects trigger via Mention extension

2. Mention extension activates suggestion system
   └─> Calls suggestion.onStart()

3. Suggestion renderer creates popup
   ├─> Creates React component (SuggestionPopup)
   ├─> Positions popup using Floating UI
   └─> Renders initial empty state

4. User types query characters (e.g., '@joh')
   └─> TipTap calls suggestion.onUpdate({ query: 'joh' })

5. Suggestion system requests items
   └─> Calls suggestion.items({ query: 'joh' })

6. ProfileSearchService searches index
   ├─> FlexSearch.search('joh')
   ├─> Returns matching profile IDs
   └─> Maps IDs to profile objects

7. Results returned to popup
   └─> React component updates with new items

8. User navigates with keyboard/mouse
   ├─> Arrow keys: Update selected index
   ├─> Enter: Call suggestion.command()
   └─> Escape: Call suggestion.onExit()

9. User selects item
   └─> suggestion.command() called with selected profile

10. Editor inserts mention node
    ├─> Replace '@joh' with mention node
    ├─> Set node attributes (id, username, etc.)
    └─> Insert trailing space

11. Popup closes
    └─> suggestion.onExit() cleanup
```

### Search Performance Flow

```
Initialization:
ProfileSearchService
  └─> Create FlexSearch index
  └─> Add all profiles to index (async batching)
  └─> Cache profile objects in Map

Search Request:
User types: '@joh'
  └─> Debounce (100-300ms)
  └─> ProfileSearchService.search('joh')
      ├─> Check cache for exact match
      ├─> Query FlexSearch index (O(log n))
      ├─> Limit results to 20 items
      ├─> Map IDs to cached profile objects (O(1))
      └─> Return results (<5ms for 10k profiles)

Rendering:
Results → SuggestionPopup
  ├─> Virtual scrolling (if >100 items)
  ├─> Lazy load avatars
  └─> Debounce selection updates
```

---

## API Contracts

### ProfileDataProvider Interface

**Purpose:** Abstract data source for profiles, allowing backend API or local cache

```typescript
interface ProfileDataProvider {
  // Fetch profiles (initial load)
  fetchProfiles(options?: {
    limit?: number
    offset?: number
    cursor?: string
  }): Promise<{
    profiles: Profile[]
    nextCursor?: string
    hasMore: boolean
  }>

  // Search profiles (server-side search)
  searchProfiles(query: string, options?: {
    limit?: number
  }): Promise<Profile[]>

  // Get single profile
  getProfile(id: string): Promise<Profile | null>

  // Lifecycle
  subscribe(callback: (event: ProfileEvent) => void): () => void
}

type ProfileEvent =
  | { type: 'added', profile: Profile }
  | { type: 'updated', profile: Profile }
  | { type: 'removed', id: string }
```

**Example Implementations:**

```typescript
// REST API provider
class RestApiProfileProvider implements ProfileDataProvider {
  constructor(private baseUrl: string) {}

  async fetchProfiles(options = {}) {
    const params = new URLSearchParams({
      limit: String(options.limit || 100),
      offset: String(options.offset || 0)
    })

    const response = await fetch(
      `${this.baseUrl}/profiles?${params}`
    )
    return response.json()
  }

  async searchProfiles(query: string, options = {}) {
    const params = new URLSearchParams({
      q: query,
      limit: String(options.limit || 20)
    })

    const response = await fetch(
      `${this.baseUrl}/profiles/search?${params}`
    )
    return response.json()
  }
}

// GraphQL provider
class GraphQLProfileProvider implements ProfileDataProvider {
  constructor(private client: GraphQLClient) {}

  async fetchProfiles(options = {}) {
    const result = await this.client.query({
      query: gql`
        query GetProfiles($limit: Int, $offset: Int) {
          profiles(limit: $limit, offset: $offset) {
            nodes {
              id
              displayName
              username
              avatarUrl
            }
            pageInfo {
              hasNextPage
              endCursor
            }
          }
        }
      `,
      variables: options
    })

    return {
      profiles: result.data.profiles.nodes,
      nextCursor: result.data.profiles.pageInfo.endCursor,
      hasMore: result.data.profiles.pageInfo.hasNextPage
    }
  }
}

// Local storage provider
class LocalStorageProfileProvider implements ProfileDataProvider {
  async fetchProfiles(options = {}) {
    const stored = localStorage.getItem('profiles')
    const profiles: Profile[] = stored ? JSON.parse(stored) : []

    const { limit = 100, offset = 0 } = options
    const slice = profiles.slice(offset, offset + limit)

    return {
      profiles: slice,
      hasMore: offset + limit < profiles.length
    }
  }

  async searchProfiles(query: string) {
    // Client-side filtering
    const stored = localStorage.getItem('profiles')
    const profiles: Profile[] = stored ? JSON.parse(stored) : []

    return profiles.filter(p =>
      p.displayName?.toLowerCase().includes(query.toLowerCase()) ||
      p.username?.toLowerCase().includes(query.toLowerCase())
    )
  }
}
```

### Editor Content Format

**JSON Content Structure:**

```typescript
interface EditorContent {
  type: 'doc'
  content: ContentNode[]
}

type ContentNode =
  | ParagraphNode
  | TextNode
  | MentionNode
  | EmojiNode

interface ParagraphNode {
  type: 'paragraph'
  content?: ContentNode[]
}

interface TextNode {
  type: 'text'
  text: string
  marks?: Mark[]
}

interface MentionNode {
  type: 'mention'
  attrs: {
    id: string
    username?: string
    displayName?: string
  }
}

interface EmojiNode {
  type: 'emoji'
  attrs: {
    id: string
    shortcode: string
    native?: string
    url?: string
  }
}

interface Mark {
  type: 'bold' | 'italic' | 'link' | string
  attrs?: Record<string, any>
}
```

**Example JSON:**
```json
{
  "type": "doc",
  "content": [
    {
      "type": "paragraph",
      "content": [
        {
          "type": "text",
          "text": "Hey "
        },
        {
          "type": "mention",
          "attrs": {
            "id": "user_123",
            "username": "johndoe",
            "displayName": "John Doe"
          }
        },
        {
          "type": "text",
          "text": " check this out "
        },
        {
          "type": "emoji",
          "attrs": {
            "id": "fire",
            "shortcode": ":fire:",
            "native": "🔥"
          }
        }
      ]
    }
  ]
}
```

**Plain Text Export:**

```typescript
function editorContentToText(content: EditorContent): string {
  return content.content
    .map(node => nodeToText(node))
    .join('\n')
}

function nodeToText(node: ContentNode): string {
  switch (node.type) {
    case 'paragraph':
      return node.content?.map(nodeToText).join('') || ''

    case 'text':
      return node.text

    case 'mention':
      return `@${node.attrs.username || node.attrs.id}`

    case 'emoji':
      return node.attrs.native || node.attrs.shortcode

    default:
      return ''
  }
}
```

**HTML Export:**

```typescript
function editorContentToHTML(content: EditorContent): string {
  return content.content
    .map(node => nodeToHTML(node))
    .join('')
}

function nodeToHTML(node: ContentNode): string {
  switch (node.type) {
    case 'paragraph':
      const children = node.content?.map(nodeToHTML).join('') || ''
      return `<p>${children}</p>`

    case 'text':
      return escapeHTML(node.text)

    case 'mention':
      return `<a href="/profile/${node.attrs.id}" class="mention">@${
        node.attrs.username || node.attrs.id
      }</a>`

    case 'emoji':
      if (node.attrs.url) {
        return `<img src="${node.attrs.url}" alt="${node.attrs.shortcode}" class="emoji" />`
      }
      return node.attrs.native || node.attrs.shortcode

    default:
      return ''
  }
}
```

---

## Implementation Details

### Phase 1: Foundation (Week 1-2)

**Goals:**
- Set up editor with basic extensions
- Implement core search service
- Create basic suggestion popup

**Tasks:**

1. **Project Setup**
   ```bash
   npm install @tiptap/core @tiptap/pm @tiptap/extension-mention
   npm install @tiptap/extension-suggestion @tiptap/starter-kit
   npm install flexsearch @floating-ui/dom
   ```

2. **Create ProfileSearchService**
   - Implement FlexSearch integration
   - Add profile CRUD operations
   - Write unit tests

3. **Create Basic Editor Component**
   - Initialize TipTap with starter kit
   - Add Mention extension
   - Test basic functionality

4. **Create Suggestion Popup**
   - Implement keyboard navigation
   - Add basic styling
   - Test accessibility

### Phase 2: Profile Integration (Week 3-4)

**Goals:**
- Integrate real profile data
- Implement data provider abstraction
- Add profile indexing

**Tasks:**

1. **Implement ProfileDataProvider**
   - Create interface
   - Implement API provider
   - Add caching layer

2. **Build Profile Indexing Pipeline**
   - Fetch initial profiles
   - Index in batches
   - Handle incremental updates

3. **Create Profile UI Components**
   - Avatar component
   - Profile suggestion item
   - Loading states

4. **Add Profile Search Features**
   - Debounced search
   - Recent profiles
   - Popular profiles

### Phase 3: Emoji Support (Week 5)

**Goals:**
- Add emoji extension
- Implement emoji search
- Support custom emoji

**Tasks:**

1. **Create EmojiSearchService**
   - Index emoji data
   - Implement search
   - Track frequently used

2. **Add Emoji Extension**
   - Configure trigger character
   - Implement suggestion provider
   - Add emoji node renderer

3. **Create Emoji UI**
   - Emoji list component
   - Emoji picker button
   - Category navigation

### Phase 4: Polish & Optimization (Week 6-7)

**Goals:**
- Performance optimization
- Mobile support
- Advanced features

**Tasks:**

1. **Performance Optimization**
   - Virtual scrolling for long lists
   - Lazy loading avatars
   - Optimize re-renders
   - Bundle size optimization

2. **Mobile Support**
   - Touch event handling
   - Responsive popups
   - Drawer for small screens
   - Keyboard handling

3. **Advanced Features**
   - Multi-mention triggers (e.g., `#` for hashtags)
   - Mention preview on hover
   - @ everyone / @ channel
   - Mention notifications

4. **Accessibility**
   - ARIA labels
   - Screen reader announcements
   - Keyboard-only navigation
   - Focus management

### Phase 5: Testing & Documentation (Week 8)

**Goals:**
- Comprehensive testing
- Documentation
- Example applications

**Tasks:**

1. **Testing**
   - Unit tests (services, utilities)
   - Integration tests (editor + search)
   - E2E tests (user flows)
   - Performance benchmarks

2. **Documentation**
   - API documentation
   - Integration guides
   - Migration guides
   - Best practices

3. **Examples**
   - Basic editor example
   - Custom mention rendering
   - Multiple trigger characters
   - Custom data providers

---

## Performance Considerations

### Search Performance

**Target Metrics:**
- Search latency: <5ms for 10,000 profiles
- Index build time: <100ms for 10,000 profiles
- Memory usage: <10MB for 10,000 profiles

**Optimization Strategies:**

1. **Indexing Strategy**
   ```typescript
   // Use forward tokenization for prefix matching
   const index = new FlexSearch.Index({
     tokenize: 'forward',  // Faster for "jo" → "john"
     cache: true,           // Cache search results
     resolution: 9,         // Balance speed vs accuracy
     context: {
       depth: 2,            // Context depth
       resolution: 3        // Context resolution
     }
   })
   ```

2. **Batch Operations**
   ```typescript
   // Add profiles in batches to avoid blocking
   async function indexProfiles(profiles: Profile[]) {
     const BATCH_SIZE = 100

     for (let i = 0; i < profiles.length; i += BATCH_SIZE) {
       const batch = profiles.slice(i, i + BATCH_SIZE)
       await Promise.all(
         batch.map(p => searchService.addProfile(p))
       )

       // Yield to browser
       if (i % 1000 === 0) {
         await new Promise(resolve => setTimeout(resolve, 0))
       }
     }
   }
   ```

3. **Result Caching**
   ```typescript
   class CachedSearchService {
     private cache = new Map<string, SearchResult>()
     private cacheExpiry = 5 * 60 * 1000 // 5 minutes

     async search(query: string): Promise<SearchResult> {
       const cached = this.cache.get(query)
       if (cached && Date.now() - cached.timestamp < this.cacheExpiry) {
         return cached.result
       }

       const result = await this.innerSearch(query)
       this.cache.set(query, {
         result,
         timestamp: Date.now()
       })

       return result
     }
   }
   ```

4. **Debouncing**
   ```typescript
   // Debounce search queries
   const debouncedSearch = useMemo(
     () => debounce(
       (query: string) => searchService.search(query),
       200  // 200ms delay
     ),
     [searchService]
   )
   ```

### Render Performance

**Target Metrics:**
- First render: <100ms
- Re-render: <16ms (60fps)
- Popup open: <50ms

**Optimization Strategies:**

1. **Virtual Scrolling**
   ```typescript
   import { useVirtualizer } from '@tanstack/react-virtual'

   function SuggestionList({ items }: { items: Profile[] }) {
     const parentRef = useRef<HTMLDivElement>(null)

     const virtualizer = useVirtualizer({
       count: items.length,
       getScrollElement: () => parentRef.current,
       estimateSize: () => 48, // Item height
       overscan: 5 // Render extra items
     })

     return (
       <div ref={parentRef} style={{ height: '300px', overflow: 'auto' }}>
         <div style={{ height: virtualizer.getTotalSize() }}>
           {virtualizer.getVirtualItems().map(virtualItem => (
             <div
               key={virtualItem.key}
               style={{
                 position: 'absolute',
                 top: 0,
                 left: 0,
                 width: '100%',
                 height: virtualItem.size,
                 transform: `translateY(${virtualItem.start}px)`
               }}
             >
               <ProfileItem profile={items[virtualItem.index]} />
             </div>
           ))}
         </div>
       </div>
     )
   }
   ```

2. **Memoization**
   ```typescript
   // Memoize expensive components
   const ProfileItem = memo(({ profile }: { profile: Profile }) => {
     return (
       <div>
         <Avatar src={profile.avatarUrl} />
         <span>{profile.displayName}</span>
       </div>
     )
   }, (prev, next) => prev.profile.id === next.profile.id)

   // Memoize search results
   const searchResults = useMemo(
     () => items.slice(0, 20),
     [items]
   )
   ```

3. **Lazy Loading**
   ```typescript
   function Avatar({ src }: { src: string }) {
     const [loaded, setLoaded] = useState(false)
     const imgRef = useRef<HTMLImageElement>(null)

     useEffect(() => {
       if (!imgRef.current) return

       const observer = new IntersectionObserver(
         (entries) => {
           if (entries[0].isIntersecting) {
             setLoaded(true)
             observer.disconnect()
           }
         },
         { rootMargin: '50px' }
       )

       observer.observe(imgRef.current)
       return () => observer.disconnect()
     }, [])

     return (
       <img
         ref={imgRef}
         src={loaded ? src : '/placeholder.png'}
         alt="Avatar"
       />
     )
   }
   ```

### Bundle Size

**Target:**
- Core editor: <50KB gzipped
- With extensions: <100KB gzipped
- Total with dependencies: <200KB gzipped

**Optimization Strategies:**

1. **Tree Shaking**
   ```typescript
   // Import only what you need
   import { Mention } from '@tiptap/extension-mention'
   // NOT: import * as TipTap from '@tiptap/core'
   ```

2. **Code Splitting**
   ```typescript
   // Lazy load heavy components
   const EmojiPicker = lazy(() => import('./EmojiPicker'))

   function Editor() {
     const [showPicker, setShowPicker] = useState(false)

     return (
       <>
         <EditorContent />
         {showPicker && (
           <Suspense fallback={<Spinner />}>
             <EmojiPicker />
           </Suspense>
         )}
       </>
     )
   }
   ```

3. **Dynamic Imports**
   ```typescript
   // Load emoji data on demand
   async function loadEmojiData() {
     const { default: emojiData } = await import('./emoji-data.json')
     return emojiData
   }
   ```

---

## Extensibility

### Custom Trigger Characters

**Example: Hashtag Suggestions**

```typescript
import { Mention } from '@tiptap/extension-mention'

const HashtagExtension = Mention.extend({
  name: 'hashtag',

  addOptions() {
    return {
      ...this.parent?.(),
      suggestion: {
        char: '#',
        items: async ({ query }) => {
          const response = await fetch(
            `/api/hashtags?q=${query}`
          )
          return response.json()
        }
      }
    }
  },

  renderLabel({ node }) {
    return `#${node.attrs.label}`
  }
})
```

### Custom Node Rendering

**Example: Rich Profile Cards**

```typescript
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'

function ProfileCard({ node }: { node: any }) {
  const { profile } = useProfile(node.attrs.id)

  return (
    <NodeViewWrapper className="profile-card">
      <img src={profile.avatarUrl} />
      <div>
        <h4>{profile.displayName}</h4>
        <p>{profile.bio}</p>
        <button>Follow</button>
      </div>
    </NodeViewWrapper>
  )
}

const RichMentionExtension = Mention.extend({
  addNodeView() {
    return ReactNodeViewRenderer(ProfileCard)
  }
})
```

### Custom Search Strategies

**Example: Fuzzy Search**

```typescript
class FuzzySearchService extends ProfileSearchService {
  private fuzzyIndex: Fuse<Profile>

  constructor(profiles: Profile[]) {
    super(profiles)

    this.fuzzyIndex = new Fuse(profiles, {
      keys: ['displayName', 'username', 'handle'],
      threshold: 0.3,
      distance: 100
    })
  }

  async search(query: string): Promise<SearchResult> {
    if (!query) return super.search(query)

    const results = this.fuzzyIndex.search(query, {
      limit: 20
    })

    return {
      items: results.map(r => r.item),
      total: results.length,
      hasMore: false
    }
  }
}
```

### Custom Popup Positions

**Example: Inline Suggestions**

```typescript
function createInlineRenderer() {
  return {
    onStart: (props) => {
      const { editor, clientRect } = props

      const popup = document.createElement('div')
      popup.className = 'inline-suggestion'

      // Position inline after cursor
      const rect = clientRect()
      popup.style.position = 'absolute'
      popup.style.left = `${rect.right}px`
      popup.style.top = `${rect.top}px`

      editor.view.dom.parentElement?.appendChild(popup)

      return popup
    },

    onUpdate: (props) => {
      // Update position as cursor moves
    },

    onExit: () => {
      // Remove popup
    }
  }
}
```

### Plugin System

**Example: Mention Analytics**

```typescript
class MentionAnalyticsPlugin {
  apply(editor: Editor) {
    editor.on('transaction', ({ transaction }) => {
      transaction.steps.forEach(step => {
        if (step.slice?.content) {
          step.slice.content.forEach(node => {
            if (node.type.name === 'mention') {
              this.trackMention(node.attrs.id)
            }
          })
        }
      })
    })
  }

  private trackMention(userId: string) {
    analytics.track('mention_added', {
      userId,
      timestamp: Date.now()
    })
  }
}

// Usage
const editor = useEditor({
  extensions: [
    // ...
  ],
  onCreate: ({ editor }) => {
    new MentionAnalyticsPlugin().apply(editor)
  }
})
```

---

## Testing Strategy

### Unit Tests

**ProfileSearchService Tests:**

```typescript
describe('ProfileSearchService', () => {
  let service: ProfileSearchService

  beforeEach(() => {
    service = new ProfileSearchService()
  })

  test('indexes profiles correctly', async () => {
    const profile: Profile = {
      id: '1',
      displayName: 'John Doe',
      username: 'johndoe'
    }

    await service.addProfile(profile)

    const results = await service.search('john')
    expect(results.items).toHaveLength(1)
    expect(results.items[0].id).toBe('1')
  })

  test('searches by multiple fields', async () => {
    await service.addProfile({
      id: '1',
      displayName: 'Alice',
      username: 'alice123'
    })

    const byName = await service.search('Alice')
    const byUsername = await service.search('alice123')

    expect(byName.items[0].id).toBe('1')
    expect(byUsername.items[0].id).toBe('1')
  })

  test('limits results', async () => {
    const profiles = Array.from({ length: 50 }, (_, i) => ({
      id: String(i),
      displayName: `User ${i}`,
      username: `user${i}`
    }))

    await service.addProfiles(profiles)

    const results = await service.search('user', { limit: 10 })
    expect(results.items).toHaveLength(10)
  })

  test('handles profile updates', async () => {
    await service.addProfile({
      id: '1',
      displayName: 'John',
      username: 'john'
    })

    await service.updateProfile('1', {
      displayName: 'John Doe'
    })

    const results = await service.search('doe')
    expect(results.items[0].displayName).toBe('John Doe')
  })
})
```

### Integration Tests

**Editor + Search Integration:**

```typescript
describe('Editor with Mentions', () => {
  let editor: Editor
  let searchService: ProfileSearchService

  beforeEach(async () => {
    searchService = new ProfileSearchService()
    await searchService.addProfiles([
      { id: '1', username: 'alice', displayName: 'Alice' },
      { id: '2', username: 'bob', displayName: 'Bob' }
    ])

    editor = new Editor({
      extensions: [
        Document,
        Paragraph,
        Text,
        Mention.configure({
          suggestion: mentionSuggestion(searchService)
        })
      ]
    })
  })

  test('triggers mention on @ character', () => {
    editor.commands.insertContent('@')

    // Should activate suggestion
    expect(editor.state.suggestion.active).toBe(true)
  })

  test('searches profiles as user types', async () => {
    editor.commands.insertContent('@ali')

    await waitFor(() => {
      const suggestions = getSuggestions(editor)
      expect(suggestions).toHaveLength(1)
      expect(suggestions[0].username).toBe('alice')
    })
  })

  test('inserts mention on selection', () => {
    editor.commands.insertContent('@ali')

    // Simulate Enter key
    editor.commands.selectSuggestion(0)

    const json = editor.getJSON()
    expect(json.content[0].content[0].type).toBe('mention')
    expect(json.content[0].content[0].attrs.id).toBe('1')
  })
})
```

### E2E Tests (Playwright Example)

```typescript
import { test, expect } from '@playwright/test'

test.describe('Mention Autocompletion', () => {
  test('shows suggestions on @ character', async ({ page }) => {
    await page.goto('/editor')

    const editor = page.locator('.ProseMirror')
    await editor.click()
    await editor.type('@')

    // Wait for suggestion popup
    await expect(page.locator('.suggestion-popup')).toBeVisible()
  })

  test('filters suggestions as user types', async ({ page }) => {
    await page.goto('/editor')

    const editor = page.locator('.ProseMirror')
    await editor.type('@ali')

    // Check filtered results
    const suggestions = page.locator('.suggestion-item')
    await expect(suggestions).toHaveCount(1)
    await expect(suggestions.first()).toContainText('alice')
  })

  test('navigates with keyboard', async ({ page }) => {
    await page.goto('/editor')

    const editor = page.locator('.ProseMirror')
    await editor.type('@')

    // Navigate with arrow keys
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowDown')
    await page.keyboard.press('ArrowUp')

    // Check selected item
    const selected = page.locator('.suggestion-item[aria-selected="true"]')
    await expect(selected).toBeVisible()
  })

  test('inserts mention on Enter', async ({ page }) => {
    await page.goto('/editor')

    const editor = page.locator('.ProseMirror')
    await editor.type('@ali')
    await page.keyboard.press('Enter')

    // Check mention was inserted
    const mention = editor.locator('.mention')
    await expect(mention).toContainText('@alice')
  })

  test('closes popup on Escape', async ({ page }) => {
    await page.goto('/editor')

    const editor = page.locator('.ProseMirror')
    await editor.type('@')

    await expect(page.locator('.suggestion-popup')).toBeVisible()

    await page.keyboard.press('Escape')

    await expect(page.locator('.suggestion-popup')).not.toBeVisible()
  })
})
```

### Performance Tests

```typescript
describe('Search Performance', () => {
  test('searches 10k profiles in <5ms', async () => {
    const profiles = Array.from({ length: 10000 }, (_, i) => ({
      id: String(i),
      displayName: `User ${i}`,
      username: `user${i}`
    }))

    const service = new ProfileSearchService(profiles)

    // Warm up
    await service.search('user')

    // Measure
    const start = performance.now()
    await service.search('user')
    const end = performance.now()

    expect(end - start).toBeLessThan(5)
  })

  test('indexes 10k profiles in <100ms', async () => {
    const profiles = Array.from({ length: 10000 }, (_, i) => ({
      id: String(i),
      displayName: `User ${i}`,
      username: `user${i}`
    }))

    const start = performance.now()
    const service = new ProfileSearchService(profiles)
    const end = performance.now()

    expect(end - start).toBeLessThan(100)
  })
})
```

---

## Migration Path

### From Plain Textarea

**Before:**
```typescript
function CommentForm() {
  const [text, setText] = useState('')

  return (
    <textarea
      value={text}
      onChange={(e) => setText(e.target.value)}
      placeholder="Write a comment..."
    />
  )
}
```

**After:**
```typescript
function CommentForm() {
  const [content, setContent] = useState<JSONContent>()

  return (
    <RichEditor
      initialContent={content}
      onUpdate={setContent}
      placeholder="Write a comment..."
      profileSearchService={profileSearchService}
    />
  )
}
```

**Migration Strategy:**
1. Keep both editors during transition
2. Feature flag for new editor
3. Gradual rollout by user cohort
4. Convert existing plain text to editor JSON
5. Support exporting back to plain text

### From Markdown Editor

**Content Conversion:**
```typescript
import { marked } from 'marked'
import TurndownService from 'turndown'

// Markdown → HTML → Editor JSON
function markdownToEditor(markdown: string): JSONContent {
  const html = marked(markdown)

  // Use TipTap's HTML parser
  const editor = new Editor({
    content: html
  })

  return editor.getJSON()
}

// Editor JSON → HTML → Markdown
function editorToMarkdown(content: JSONContent): string {
  const html = editorContentToHTML(content)
  const turndown = new TurndownService()

  // Custom rule for mentions
  turndown.addRule('mention', {
    filter: (node) => {
      return node.nodeName === 'A' &&
        node.classList.contains('mention')
    },
    replacement: (content, node) => {
      const username = node.textContent?.replace('@', '')
      return `@${username}`
    }
  })

  return turndown.turndown(html)
}
```

### From Draft.js

**State Conversion:**
```typescript
import { convertFromRaw, convertToRaw } from 'draft-js'

function draftToEditor(rawContent: any): JSONContent {
  const contentState = convertFromRaw(rawContent)
  const blocks = contentState.getBlocksAsArray()

  return {
    type: 'doc',
    content: blocks.map(block => ({
      type: 'paragraph',
      content: [
        {
          type: 'text',
          text: block.getText()
        }
      ]
    }))
  }
}

function editorToDraft(content: JSONContent): any {
  const blocks = content.content.map((node, i) => ({
    key: String(i),
    text: nodeToText(node),
    type: 'unstyled',
    depth: 0,
    inlineStyleRanges: [],
    entityRanges: [],
    data: {}
  }))

  return {
    blocks,
    entityMap: {}
  }
}
```

---

## Appendix

### Complete Example Implementation

**Full Editor with Mentions:**

```typescript
import { useEditor, EditorContent } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Mention from '@tiptap/extension-mention'
import { ReactRenderer } from '@tiptap/react'
import tippy from 'tippy.js'

// Main editor component
export function Editor() {
  const profileSearchService = useProfileSearch()

  const editor = useEditor({
    extensions: [
      StarterKit,
      Mention.configure({
        suggestion: {
          items: async ({ query }) => {
            const result = await profileSearchService.search(query, {
              limit: 20
            })
            return result.items
          },

          render: () => {
            let component: ReactRenderer
            let popup: any

            return {
              onStart: (props) => {
                component = new ReactRenderer(SuggestionList, {
                  props,
                  editor: props.editor
                })

                popup = tippy('body', {
                  getReferenceClientRect: props.clientRect,
                  appendTo: () => document.body,
                  content: component.element,
                  showOnCreate: true,
                  interactive: true,
                  trigger: 'manual',
                  placement: 'bottom-start'
                })
              },

              onUpdate(props) {
                component.updateProps(props)

                popup[0].setProps({
                  getReferenceClientRect: props.clientRect
                })
              },

              onKeyDown(props) {
                if (props.event.key === 'Escape') {
                  popup[0].hide()
                  return true
                }

                return component.ref?.onKeyDown(props)
              },

              onExit() {
                popup[0].destroy()
                component.destroy()
              }
            }
          }
        }
      })
    ],
    content: '<p>Type @ to mention someone</p>'
  })

  return <EditorContent editor={editor} />
}

// Suggestion list component
const SuggestionList = forwardRef((props: any, ref) => {
  const [selectedIndex, setSelectedIndex] = useState(0)

  const selectItem = (index: number) => {
    const item = props.items[index]
    if (item) {
      props.command({ id: item.id, label: item.username })
    }
  }

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }: any) => {
      if (event.key === 'ArrowUp') {
        setSelectedIndex((prev) =>
          (prev + props.items.length - 1) % props.items.length
        )
        return true
      }

      if (event.key === 'ArrowDown') {
        setSelectedIndex((prev) =>
          (prev + 1) % props.items.length
        )
        return true
      }

      if (event.key === 'Enter') {
        selectItem(selectedIndex)
        return true
      }

      return false
    }
  }))

  return (
    <div className="suggestion-list">
      {props.items.map((item: Profile, index: number) => (
        <button
          key={item.id}
          className={index === selectedIndex ? 'selected' : ''}
          onClick={() => selectItem(index)}
          onMouseEnter={() => setSelectedIndex(index)}
        >
          <img src={item.avatarUrl} alt={item.displayName} />
          <span>{item.displayName}</span>
          <span>@{item.username}</span>
        </button>
      ))}
    </div>
  )
})

// Profile search hook
function useProfileSearch() {
  const [service] = useState(() => {
    const service = new ProfileSearchService()

    // Load initial profiles
    fetch('/api/profiles')
      .then(r => r.json())
      .then(profiles => service.addProfiles(profiles))

    return service
  })

  return service
}
```

### CSS Styles

```css
/* Editor styles */
.ProseMirror {
  padding: 1rem;
  min-height: 200px;
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
  outline: none;
}

.ProseMirror:focus {
  border-color: #3b82f6;
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
}

.ProseMirror p.is-editor-empty:first-child::before {
  content: attr(data-placeholder);
  float: left;
  color: #9ca3af;
  pointer-events: none;
  height: 0;
}

/* Mention styles */
.mention {
  color: #3b82f6;
  background-color: rgba(59, 130, 246, 0.1);
  padding: 0.125rem 0.25rem;
  border-radius: 0.25rem;
  text-decoration: none;
  cursor: pointer;
}

.mention:hover {
  background-color: rgba(59, 130, 246, 0.2);
}

/* Suggestion popup styles */
.suggestion-list {
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 0.5rem;
  box-shadow: 0 10px 15px -3px rgba(0, 0, 0, 0.1);
  padding: 0.5rem;
  max-height: 300px;
  overflow-y: auto;
  min-width: 300px;
}

.suggestion-list button {
  display: flex;
  align-items: center;
  gap: 0.75rem;
  width: 100%;
  padding: 0.5rem;
  border: none;
  background: transparent;
  border-radius: 0.375rem;
  cursor: pointer;
  text-align: left;
  transition: background-color 0.15s;
}

.suggestion-list button:hover,
.suggestion-list button.selected {
  background-color: #f3f4f6;
}

.suggestion-list img {
  width: 2rem;
  height: 2rem;
  border-radius: 9999px;
  object-fit: cover;
}

.suggestion-list span:first-of-type {
  font-weight: 500;
  color: #111827;
}

.suggestion-list span:last-of-type {
  font-size: 0.875rem;
  color: #6b7280;
}

/* Loading state */
.suggestion-list.loading {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
}

/* Empty state */
.suggestion-list.empty {
  padding: 2rem;
  text-align: center;
  color: #6b7280;
}
```

### Configuration Examples

**Basic Configuration:**
```typescript
const editor = useEditor({
  extensions: [
    StarterKit,
    Mention.configure({
      suggestion: mentionSuggestion
    })
  ]
})
```

**Advanced Configuration:**
```typescript
const editor = useEditor({
  extensions: [
    StarterKit.configure({
      history: {
        depth: 100,
        newGroupDelay: 500
      }
    }),

    Mention.configure({
      HTMLAttributes: {
        class: 'mention'
      },
      suggestion: {
        char: '@',
        allowSpaces: false,
        startOfLine: false,
        items: async ({ query }) => {
          return await searchProfiles(query)
        },
        render: mentionRenderer,
        command: ({ editor, range, props }) => {
          editor
            .chain()
            .focus()
            .insertContentAt(range, [
              {
                type: 'mention',
                attrs: props
              },
              { type: 'text', text: ' ' }
            ])
            .run()
        }
      }
    }),

    // Multiple mention types
    Mention.extend({ name: 'hashtag' }).configure({
      suggestion: {
        char: '#',
        items: async ({ query }) => {
          return await searchHashtags(query)
        }
      }
    })
  ],

  editorProps: {
    attributes: {
      class: 'prose prose-sm focus:outline-none'
    }
  },

  onUpdate: ({ editor }) => {
    console.log(editor.getJSON())
  }
})
```

---

## Conclusion

This design document provides a comprehensive blueprint for implementing a rich text editor with profile and emoji autocompletion. The architecture emphasizes:

- **Modularity**: Clear separation between search, UI, and editor logic
- **Performance**: Efficient indexing and rendering strategies
- **Extensibility**: Easy to add new mention types and customize behavior
- **Developer Experience**: Clean APIs and comprehensive documentation

The recommended technology stack (TipTap + FlexSearch + Floating UI) provides a solid foundation that balances functionality, performance, and maintainability.

### Next Steps

1. Review this document with the team
2. Set up development environment
3. Implement Phase 1 (Foundation)
4. Gather feedback and iterate
5. Continue with subsequent phases

### Resources

- [TipTap Documentation](https://tiptap.dev/)
- [FlexSearch Documentation](https://github.com/nextapps-de/flexsearch)
- [Floating UI Documentation](https://floating-ui.com/)
- [ProseMirror Guide](https://prosemirror.net/docs/guide/)
