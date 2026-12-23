// Reconnecting runner for sing-box gRPC-Web server-streaming RPCs.
// Mirrors the resilience of ReconnectingWebSocket used by the Clash API path.
import { Code, ConnectError } from '@connectrpc/connect'

export interface StreamHandle {
  close: () => void
  retryNow?: () => void
}

export const isTerminalStreamError = (err: unknown): boolean => {
  if (!(err instanceof ConnectError)) return false
  return (
    err.code === Code.Unimplemented ||
    err.code === Code.NotFound ||
    err.code === Code.Unauthenticated ||
    err.code === Code.PermissionDenied
  )
}

export const runStream = <T>(
  factory: (signal: AbortSignal) => AsyncIterable<T>,
  onMessage: (msg: T) => void,
  options: {
    onError?: (err: unknown, terminal: boolean) => void
    resetBackoffOnMessage?: boolean
  } = {},
): StreamHandle => {
  let controller: AbortController | null = null
  let closed = false
  let attempt = 0
  let skipBackoff = false
  let wakeBackoff: (() => void) | null = null

  const waitBackoff = (delayMs: number) =>
    new Promise<void>((resolve) => {
      if (closed || skipBackoff) {
        resolve()
        return
      }
      const finish = () => {
        clearTimeout(timer)
        wakeBackoff = null
        resolve()
      }
      const timer = setTimeout(finish, delayMs)
      wakeBackoff = finish
    })

  const loop = async () => {
    while (!closed) {
      controller = new AbortController()
      try {
        for await (const msg of factory(controller.signal)) {
          if (closed) return
          if (options.resetBackoffOnMessage !== false) attempt = 0
          onMessage(msg)
        }
      } catch (err) {
        if (closed) return
        const terminal = isTerminalStreamError(err)
        options.onError?.(err, terminal)
        if (terminal) return
      }
      if (closed) return
      const delay = Math.min(1000 * 2 ** attempt, 15000)
      attempt += 1
      await waitBackoff(delay)
      if (skipBackoff) {
        skipBackoff = false
        attempt = 0
      }
    }
  }

  void loop()

  return {
    close: () => {
      closed = true
      controller?.abort()
      wakeBackoff?.()
    },
    retryNow: () => {
      if (closed) return
      skipBackoff = true
      wakeBackoff?.()
    },
  }
}

// Coalesce high-frequency stream frames into 50ms batches (first frame flushes immediately).
export const createBatcher = <T>(consume: (batch: T[]) => void, windowMs = 50) => {
  let initial = true
  let pending: T[] = []
  let timer: ReturnType<typeof setTimeout> | undefined

  const flush = () => {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (pending.length === 0) return
    const batch = pending
    pending = []
    consume(batch)
  }

  return {
    push: (item: T) => {
      pending.push(item)
      if (initial) {
        initial = false
        flush()
      } else if (timer === undefined) {
        timer = setTimeout(flush, windowMs)
      }
    },
    flush,
    clear: () => {
      if (timer !== undefined) {
        clearTimeout(timer)
        timer = undefined
      }
      pending = []
    },
  }
}
