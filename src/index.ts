/**
 * @mindthread/threads-api
 *
 * Unofficial Threads API SDK for Node.js
 * Built by MindThread (https://mindthread.tw)
 *
 * Features:
 * - Publish text & image posts
 * - Reply to posts/comments
 * - Delete posts
 * - Get post insights (views, likes, replies, reposts, quotes, shares)
 * - Token management (exchange & refresh)
 * - Public profile and post lookup
 * - Keyword search
 * - Location tagging
 * - Mention tracking
 *
 * @example
 * ```typescript
 * import { ThreadsClient } from '@mindthread/threads-api'
 *
 * const client = new ThreadsClient({
 *   userId: 'your-threads-user-id',
 *   accessToken: 'your-access-token',
 * })
 *
 * // Publish a post
 * const post = await client.publish('Hello from Threads API!')
 * console.log('Published:', post.id)
 *
 * // Get insights
 * const insights = await client.getInsights(post.id)
 * console.log('Views:', insights.views)
 * ```
 */

const THREADS_API = 'https://graph.threads.net/v1.0'
const DEFAULT_TIMEOUT = 30_000
// Waits before each container status check. Meta suggests about 30 seconds, then
// one check per minute for at most 5 minutes. The early first check is there
// because text containers are usually ready within a few seconds.
const STATUS_CHECK_DELAYS = [3_000, 27_000, 60_000, 60_000, 60_000, 60_000]

// ─── Types ───────────────────────────────────────────────────────────────────

export interface ThreadsClientConfig {
  /** Your Threads user ID (numeric string) */
  userId: string
  /** Long-lived access token */
  accessToken: string
  /** Request timeout in ms (default: 30000) */
  timeout?: number
}

export interface PublishResult {
  id: string
}

export interface TokenResult {
  access_token: string
  token_type: string
  expires_in: number
}

export interface UserProfile {
  id: string
  username: string
  name: string
  threads_profile_picture_url: string
}

/** The API does not return a user ID here. Counts other than followers cover the past 7 days. */
export interface PublicProfile {
  username: string
  name: string
  profile_picture_url: string
  biography: string
  is_verified: boolean
  follower_count: number
  likes_count: number
  quotes_count: number
  replies_count: number
  reposts_count: number
  views_count: number
}

export interface PostInsights {
  likes: number
  replies: number
  reposts: number
  quotes: number
  views: number
  shares: number
}

export interface PublicPost {
  id: string
  text: string
  timestamp: string
  media_type: string
  media_url?: string
  permalink: string
}

export interface SearchResult {
  id: string
  text: string
  media_type: string
  permalink: string
  timestamp: string
  username: string
}

export interface Location {
  id: string
  name: string
}

export interface Mention {
  id: string
  text: string
  timestamp: string
  username: string
  media_type: string
  permalink: string
}

export interface SearchOptions {
  searchType?: 'TOP' | 'RECENT'
  mediaType?: 'TEXT' | 'IMAGE' | 'VIDEO'
  authorUsername?: string
  limit?: number
}

/** Thrown when Threads answers with an error. Code 190 means the access token is invalid. */
export class ThreadsApiError extends Error {
  constructor(message: string, readonly status: number, readonly code?: number) {
    super(message)
    this.name = 'ThreadsApiError'
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function fetchWithTimeout(
  url: string,
  options?: RequestInit,
  timeout = DEFAULT_TIMEOUT
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeout)
  try {
    return await fetch(url, { ...options, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function handleError(res: Response, context: string): Promise<never> {
  const err = await res.json().catch(() => ({}))
  // The OAuth code exchange can report failures as a flat { error_message }.
  const message = (err as any)?.error?.message || (err as any)?.error_message || res.statusText
  throw new ThreadsApiError(
    `[Threads API] ${context} failed (${res.status}): ${message}`,
    res.status,
    (err as any)?.error?.code
  )
}

/** Wait until a media container is FINISHED. Throws if it failed, expired or never got ready. */
async function waitForContainer(
  creationId: string,
  accessToken: string,
  timeout: number,
  context: string
): Promise<void> {
  const params = new URLSearchParams({ fields: 'status,error_message', access_token: accessToken })
  let last = 'unknown'
  for (const delay of STATUS_CHECK_DELAYS) {
    await sleep(delay)
    let data: { status?: string; error_message?: string }
    try {
      const res = await fetchWithTimeout(`${THREADS_API}/${creationId}?${params}`, undefined, timeout)
      if (!res.ok) await handleError(res, `${context} status`)
      data = await res.json()
    } catch (error) {
      if (error instanceof ThreadsApiError && error.code === 190) throw error
      // Any other failed check should not abandon a container that may still be fine.
      last = (error as Error).message
      continue
    }
    last = data.status ?? 'unknown'
    if (last === 'FINISHED' || last === 'PUBLISHED') return
    if (last === 'ERROR' || last === 'EXPIRED') {
      throw new Error(`[Threads API] ${context} container ${last}: ${data.error_message ?? 'no reason given'}`)
    }
  }
  throw new Error(`[Threads API] ${context} container ${creationId} was not ready in time (last status: ${last})`)
}

/**
 * Publish flow:
 * 1. Create a media container (draft)
 * 2. Wait until Threads reports it as FINISHED
 * 3. Publish the container
 */
async function twoStepPublish(
  userId: string,
  accessToken: string,
  params: Record<string, string>,
  timeout: number,
  context: string
): Promise<PublishResult> {
  // Step 1: Create draft
  const createRes = await fetchWithTimeout(
    `${THREADS_API}/${userId}/threads`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, access_token: accessToken }),
    },
    timeout
  )

  if (!createRes.ok) await handleError(createRes, `${context} create`)

  const { id: creationId } = await createRes.json()
  if (!creationId) throw new Error(`[Threads API] ${context} returned no creation_id`)

  // Step 2: Wait until it is ready
  await waitForContainer(creationId, accessToken, timeout, context)

  // Step 3: Publish
  const publishRes = await fetchWithTimeout(
    `${THREADS_API}/${userId}/threads_publish`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        creation_id: creationId,
        access_token: accessToken,
      }),
    },
    timeout
  )

  if (!publishRes.ok) await handleError(publishRes, `${context} publish`)
  return publishRes.json()
}

// ─── Client ──────────────────────────────────────────────────────────────────

export class ThreadsClient {
  private userId: string
  private accessToken: string
  private timeout: number

  constructor(config: ThreadsClientConfig) {
    if (!config.userId) throw new Error('userId is required')
    if (!config.accessToken) throw new Error('accessToken is required')
    this.userId = config.userId
    this.accessToken = config.accessToken
    this.timeout = config.timeout ?? DEFAULT_TIMEOUT
  }

  // ── Publishing ───────────────────────────────────────────────────────────

  /** Publish a text post */
  async publish(text: string): Promise<PublishResult> {
    return twoStepPublish(
      this.userId, this.accessToken,
      { media_type: 'TEXT', text },
      this.timeout, 'Text post'
    )
  }

  /** Publish an image post (requires a publicly accessible image URL) */
  async publishImage(text: string, imageUrl: string): Promise<PublishResult> {
    return twoStepPublish(
      this.userId, this.accessToken,
      { media_type: 'IMAGE', text, image_url: imageUrl },
      this.timeout, 'Image post'
    )
  }

  /** Publish a text post with location tag */
  async publishWithLocation(text: string, locationId: string): Promise<PublishResult> {
    return twoStepPublish(
      this.userId, this.accessToken,
      { media_type: 'TEXT', text, location_id: locationId },
      this.timeout, 'Location post'
    )
  }

  /** Reply to a post or comment */
  async reply(replyToId: string, text: string): Promise<PublishResult> {
    return twoStepPublish(
      this.userId, this.accessToken,
      { media_type: 'TEXT', text, reply_to_id: replyToId },
      this.timeout, 'Reply'
    )
  }

  // ── Post Management ──────────────────────────────────────────────────────

  /** Delete a published post */
  async delete(postId: string): Promise<{ success: boolean }> {
    const res = await fetchWithTimeout(
      `${THREADS_API}/${postId}?access_token=${this.accessToken}`,
      { method: 'DELETE' },
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Delete')
    const data = await res.json()
    return { success: data.success === true }
  }

  /** Get insights for one of your own posts (requires threads_manage_insights) */
  async getInsights(postId: string): Promise<PostInsights> {
    const metric = 'views,likes,replies,reposts,quotes,shares'
    const res = await fetchWithTimeout(
      `${THREADS_API}/${postId}/insights?metric=${metric}&access_token=${this.accessToken}`,
      undefined,
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Get insights')
    const { data = [] }: { data?: { name: string; values?: { value: number }[] }[] } = await res.json()
    const value = (name: string) => data.find((item) => item.name === name)?.values?.[0]?.value ?? 0
    return {
      likes: value('likes'),
      replies: value('replies'),
      reposts: value('reposts'),
      quotes: value('quotes'),
      views: value('views'),
      shares: value('shares'),
    }
  }

  // ── Profile ──────────────────────────────────────────────────────────────

  /** Get the authenticated user's profile */
  async getProfile(): Promise<UserProfile> {
    const fields = 'id,username,name,threads_profile_picture_url'
    const res = await fetchWithTimeout(
      `${THREADS_API}/me?fields=${fields}&access_token=${this.accessToken}`,
      undefined,
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Get profile')
    return res.json()
  }

  /**
   * Get a public profile by exact username (requires threads_profile_discovery).
   * Threads only returns public profiles with at least 100 followers.
   */
  async getPublicProfile(username: string): Promise<PublicProfile> {
    const params = new URLSearchParams({
      username,
      fields: 'username,name,profile_picture_url,biography,is_verified,follower_count,likes_count,quotes_count,replies_count,reposts_count,views_count',
      access_token: this.accessToken,
    })
    const res = await fetchWithTimeout(
      `${THREADS_API}/profile_lookup?${params}`,
      undefined,
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Get public profile')
    return res.json()
  }

  /** Get recent posts of a public profile by exact username (requires threads_profile_discovery) */
  async getUserPosts(username: string, limit = 25): Promise<PublicPost[]> {
    const params = new URLSearchParams({
      username,
      fields: 'id,text,timestamp,media_type,media_url,permalink',
      limit: String(limit),
      access_token: this.accessToken,
    })
    const res = await fetchWithTimeout(
      `${THREADS_API}/profile_posts?${params}`,
      undefined,
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Get user posts')
    const data = await res.json()
    return data.data || []
  }

  // ── Search & Discovery ───────────────────────────────────────────────────

  /** Search public posts by keyword (requires threads_keyword_search) */
  async search(query: string, options?: SearchOptions): Promise<SearchResult[]> {
    const params = new URLSearchParams({
      q: query,
      fields: 'id,text,media_type,permalink,timestamp,username',
      access_token: this.accessToken,
    })
    if (options?.searchType) params.set('search_type', options.searchType)
    if (options?.mediaType) params.set('media_type', options.mediaType)
    if (options?.authorUsername) params.set('author_username', options.authorUsername)
    if (options?.limit) params.set('limit', String(Math.min(options.limit, 100)))

    const res = await fetchWithTimeout(
      `${THREADS_API}/keyword_search?${params}`,
      undefined,
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Keyword search')
    const data = await res.json()
    return data.data || []
  }

  /** Search for locations to tag (requires threads_location_tagging) */
  async searchLocations(query: string): Promise<Location[]> {
    const params = new URLSearchParams({
      q: query,
      access_token: this.accessToken,
    })
    const res = await fetchWithTimeout(
      `${THREADS_API}/location_search?${params}`,
      undefined,
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Search locations')
    const data = await res.json()
    return data.data || []
  }

  /** Get posts that mention the authenticated user (requires threads_manage_mentions) */
  async getMentions(limit = 25): Promise<Mention[]> {
    const fields = 'id,text,timestamp,username,media_type,permalink'
    const res = await fetchWithTimeout(
      `${THREADS_API}/${this.userId}/mentions?fields=${fields}&limit=${limit}&access_token=${this.accessToken}`,
      undefined,
      this.timeout
    )
    if (!res.ok) await handleError(res, 'Get mentions')
    const data = await res.json()
    return data.data || []
  }
}

// ─── Static Token Utilities ──────────────────────────────────────────────────

export class ThreadsAuth {
  /**
   * Exchange authorization code for a short-lived access token.
   *
   * Note: Threads user IDs are 64-bit integers that exceed JavaScript's
   * Number.MAX_SAFE_INTEGER. This method extracts the user_id from the raw
   * response string to avoid precision loss from JSON.parse().
   */
  static async exchangeCode(
    code: string,
    appId: string,
    appSecret: string,
    redirectUri: string
  ): Promise<{ access_token: string; user_id: string }> {
    const res = await fetchWithTimeout(
      'https://graph.threads.net/oauth/access_token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: appId,
          client_secret: appSecret,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
          code,
        }),
      }
    )

    if (!res.ok) await handleError(res, 'Code exchange')

    // Parse user_id from raw text to avoid 64-bit precision loss
    const rawBody = await res.text()
    const data = JSON.parse(rawBody)
    const userIdMatch = rawBody.match(/"user_id"\s*:\s*(\d+)/)
    const user_id = userIdMatch ? userIdMatch[1] : String(data.user_id)

    return { access_token: data.access_token, user_id }
  }

  /** Exchange a short-lived token for a long-lived token (60 days) */
  static async exchangeForLongLived(
    shortLivedToken: string,
    appSecret: string
  ): Promise<TokenResult> {
    const params = new URLSearchParams({
      grant_type: 'th_exchange_token',
      client_secret: appSecret,
      access_token: shortLivedToken,
    })

    const res = await fetchWithTimeout(
      `https://graph.threads.net/access_token?${params}`
    )
    if (!res.ok) await handleError(res, 'Token exchange')
    return res.json()
  }

  /** Refresh a long-lived token (at least 24 hours old, before its 60-day expiry) */
  static async refreshToken(currentToken: string): Promise<TokenResult> {
    const params = new URLSearchParams({
      grant_type: 'th_refresh_token',
      access_token: currentToken,
    })

    const res = await fetchWithTimeout(
      `https://graph.threads.net/refresh_access_token?${params}`
    )
    if (!res.ok) await handleError(res, 'Token refresh')
    return res.json()
  }
}
