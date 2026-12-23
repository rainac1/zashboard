import { StartedService } from '@/gen/daemon/started_service_pb'
import { isOpaqueNetworkError, type ProbeResult } from '@/helper/connectivity'
import { getSingboxSecret, getSingboxUrlFromBackend } from '@/helper/utils'
import { activeBackend } from '@/store/setup'
import type { Backend } from '@/types'
import {
  Code,
  ConnectError,
  createClient,
  type Client,
  type Interceptor,
} from '@connectrpc/connect'
import { createGrpcWebTransport } from '@connectrpc/connect-web'
import { getSingboxLanguage } from './language'

const headersInterceptor = (secret: string): Interceptor => {
  return (next) => (request) => {
    request.header.set('Accept-Language', getSingboxLanguage())
    if (secret) request.header.set('Authorization', `Bearer ${secret}`)
    return next(request)
  }
}

export class SingboxClient {
  readonly client: Client<typeof StartedService>

  constructor(baseUrl: string, secret: string) {
    this.client = createClient(
      StartedService,
      createGrpcWebTransport({
        baseUrl,
        interceptors: [headersInterceptor(secret)],
      }),
    )
  }
}

// --- Singleton manager keyed to the active backend's sing-box channel ---

let current: { key: string; client: SingboxClient } | null = null
const probeClients = new Map<string, SingboxClient>()

const backendKey = (backend: Backend) =>
  `${backend.uuid}|${getSingboxUrlFromBackend(backend)}|${getSingboxSecret(backend)}`

export const getSingboxClient = (): SingboxClient | null => {
  const backend = activeBackend.value
  const baseUrl = backend ? getSingboxUrlFromBackend(backend) : ''
  if (!backend || !baseUrl) {
    current = null
    return null
  }
  const key = backendKey(backend)
  if (current?.key === key) return current.client
  current = { key, client: new SingboxClient(baseUrl, getSingboxSecret(backend)) }
  return current.client
}

const getProbeClient = (baseUrl: string, secret: string): Client<typeof StartedService> => {
  const key = `${baseUrl}|${secret}`
  let entry = probeClients.get(key)
  if (!entry) {
    entry = new SingboxClient(baseUrl, secret)
    if (probeClients.size >= 16) {
      const oldest = probeClients.keys().next().value
      if (oldest !== undefined) probeClients.delete(oldest)
    }
    probeClients.set(key, entry)
  }
  return entry.client
}

// 连通性探测。与 Clash 通道同形(见 api/clash.ts 的 probeClashChannel):
// 打的是面板实际在用的 gRPC getVersion,失败时把能确知的分类挑出来。
export const probeSingboxChannel = async (
  backend: Backend,
  timeout = 10000,
  signal?: AbortSignal,
): Promise<ProbeResult> => {
  const startAt = Date.now()
  const latency = () => Date.now() - startAt
  const baseUrl = getSingboxUrlFromBackend(backend)

  if (!baseUrl) {
    return { ok: false, latency: 0, kind: 'http', message: 'Invalid sing-box API address' }
  }

  const client = getProbeClient(baseUrl, getSingboxSecret(backend))
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeout)
  const onAbort = () => controller.abort()

  if (signal?.aborted) {
    clearTimeout(timer)
    return { ok: false, latency: latency(), kind: 'network', message: 'Aborted' }
  }
  signal?.addEventListener('abort', onAbort, { once: true })

  try {
    await client.getVersion({}, { signal: controller.signal })
    return { ok: true, latency: latency() }
  } catch (e) {
    const code = e instanceof ConnectError ? e.code : undefined
    const message = e instanceof Error ? e.message : String(e)

    if (code === Code.Unauthenticated || code === Code.PermissionDenied) {
      return { ok: false, latency: latency(), kind: 'unauthorized', message: 'Unauthenticated' }
    }

    if (timedOut || code === Code.DeadlineExceeded) {
      return { ok: false, latency: latency(), kind: 'timeout', message: 'Timeout' }
    }

    if (signal?.aborted) {
      return { ok: false, latency: latency(), kind: 'network', message: 'Aborted' }
    }

    // 仅当确实是网络/CORS 级错误时归类为 network，避免把代理返回的 HTTP 错误误诊为 corsBlocked。
    const isNetworkError =
      code === undefined ||
      ((code === Code.Unavailable || code === Code.Unknown) && isOpaqueNetworkError(message))

    return {
      ok: false,
      latency: latency(),
      kind: isNetworkError ? 'network' : 'http',
      message,
    }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
}
