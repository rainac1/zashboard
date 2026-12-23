import type { DescMessage, MessageInitShape, MessageShape } from '@bufbuild/protobuf'
import { create, fromBinary, toBinary } from '@bufbuild/protobuf'
import { getSingboxLanguage } from './language'

// Bidirectional gRPC streaming over the improbable-eng/grpc-web
// "grpc-websockets" subprotocol that the sing-box API service accepts.
// ConnectRPC's grpc-web transport can't do client/bidi streaming, so the
// terminal (Tailscale SSH) needs this WebSocket-based transport.
// Ported from sing-box-dashboard (src/api/websocket.ts).

export interface GrpcStatus {
  code: number
  message: string
}

export interface WebSocketStreamOptions<Req extends DescMessage, Res extends DescMessage> {
  baseUrl: string
  secret: string
  language?: string
  service: string
  method: string
  requestSchema: Req
  responseSchema: Res
  onMessage(message: MessageShape<Res>): void
  onEnd(status: GrpcStatus | null, error?: string): void
}

const FINISH_SEND = new Uint8Array([1]) as Uint8Array<ArrayBuffer>

export class GrpcWebSocketStream<Req extends DescMessage, Res extends DescMessage> {
  private socket: WebSocket | null = null
  private chunks: Uint8Array[] = []
  private chunkHead = 0
  private bufferedBytes = 0
  private pendingSends: Uint8Array<ArrayBuffer>[] = []
  private opened = false
  private ended = false
  private hadError = false
  private headersSeen = false
  private status: GrpcStatus | null = null

  constructor(private options: WebSocketStreamOptions<Req, Res>) {
    const baseUrl = options.baseUrl.replace(/^http/, 'ws')
    let socket: WebSocket
    try {
      socket = new WebSocket(`${baseUrl}/${options.service}/${options.method}`, [
        'grpc-websockets',
      ])
    } catch (error) {
      queueMicrotask(() => this.end(null, String(error)))
      return
    }
    this.socket = socket
    socket.binaryType = 'arraybuffer'
    socket.onopen = () => {
      const lang = options.language ?? getSingboxLanguage()
      let headers = `content-type: application/grpc-web+proto\r\nx-grpc-web: 1\r\naccept-language: ${lang}\r\n`
      if (options.secret) {
        headers += `authorization: Bearer ${options.secret}\r\n`
      }
      socket.send(new TextEncoder().encode(headers))
      this.opened = true
      for (const pending of this.pendingSends) {
        socket.send(pending)
      }
      this.pendingSends = []
    }
    socket.onmessage = (event) => {
      this.receive(new Uint8Array(event.data as ArrayBuffer))
    }
    socket.onerror = () => {
      // Wait for onclose so close code/reason aren't swallowed.
      this.hadError = true
    }
    socket.onclose = (event) => {
      if (this.status) {
        this.end(this.status)
      } else {
        const fallback = this.hadError
          ? 'websocket connection failed'
          : 'websocket closed unexpectedly'
        this.end(null, event.reason || (event.code ? `${fallback} (${event.code})` : fallback))
      }
    }
  }

  send(message: MessageInitShape<Req>) {
    if (this.ended || this.socket === null) {
      return
    }
    const data = toBinary(this.options.requestSchema, create(this.options.requestSchema, message))
    const frame = new Uint8Array(6 + data.length)
    // frame[0]: websocket payload marker (0 = data); frame[1..5]: gRPC frame
    // header (flag + big-endian length).
    frame[2] = (data.length >>> 24) & 0xff
    frame[3] = (data.length >>> 16) & 0xff
    frame[4] = (data.length >>> 8) & 0xff
    frame[5] = data.length & 0xff
    frame.set(data, 6)
    this.enqueue(frame)
  }

  finishSend() {
    this.enqueue(FINISH_SEND)
  }

  close() {
    this.ended = true
    this.pendingSends = []
    this.chunks = []
    this.chunkHead = 0
    this.bufferedBytes = 0
    this.socket?.close()
  }

  private enqueue(frame: Uint8Array<ArrayBuffer>) {
    if (this.ended || this.socket === null) {
      return
    }
    if (this.opened) {
      if (this.socket.readyState === WebSocket.OPEN) {
        this.socket.send(frame)
      }
    } else {
      this.pendingSends.push(frame)
    }
  }

  private end(status: GrpcStatus | null, error?: string) {
    if (this.ended) {
      return
    }
    this.ended = true
    this.pendingSends = []
    this.chunks = []
    this.chunkHead = 0
    this.bufferedBytes = 0
    this.socket?.close()
    this.options.onEnd(status, error)
  }

  private peekByte(offset: number): number {
    let remaining = offset
    let i = 0
    let pos = this.chunkHead
    while (i < this.chunks.length) {
      const avail = this.chunks[i].length - pos
      if (remaining < avail) return this.chunks[i][pos + remaining]
      remaining -= avail
      i++
      pos = 0
    }
    return 0
  }

  private readBytes(count: number): Uint8Array {
    if (count === 0) return new Uint8Array(0)
    const first = this.chunks[0]
    const firstAvail = first.length - this.chunkHead
    if (firstAvail >= count) {
      const slice = first.subarray(this.chunkHead, this.chunkHead + count)
      this.chunkHead += count
      this.bufferedBytes -= count
      if (this.chunkHead === first.length) {
        this.chunks.shift()
        this.chunkHead = 0
      }
      return slice
    }
    const out = new Uint8Array(count)
    let written = 0
    while (written < count) {
      const head = this.chunks[0]
      const avail = head.length - this.chunkHead
      const take = Math.min(avail, count - written)
      out.set(head.subarray(this.chunkHead, this.chunkHead + take), written)
      written += take
      this.chunkHead += take
      this.bufferedBytes -= take
      if (this.chunkHead === head.length) {
        this.chunks.shift()
        this.chunkHead = 0
      }
    }
    return out
  }

  private receive(chunk: Uint8Array) {
    if (this.ended) {
      return
    }
    if (chunk.length > 0) {
      this.chunks.push(chunk)
      this.bufferedBytes += chunk.length
    }
    while (this.bufferedBytes >= 5) {
      const flag = this.peekByte(0)
      const length =
        ((this.peekByte(1) << 24) |
          (this.peekByte(2) << 16) |
          (this.peekByte(3) << 8) |
          this.peekByte(4)) >>>
        0
      if (this.bufferedBytes < 5 + length) {
        return
      }
      this.readBytes(5)
      const body = this.readBytes(length)
      if ((flag & 0x80) !== 0) {
        this.receiveMetadata(body)
      } else {
        try {
          this.options.onMessage(fromBinary(this.options.responseSchema, body))
        } catch (error) {
          this.end(null, `decode response: ${String(error)}`)
          return
        }
      }
    }
  }

  private receiveMetadata(body: Uint8Array) {
    const text = new TextDecoder().decode(body)
    const headers: Record<string, string> = {}
    for (const line of text.split('\r\n')) {
      const separator = line.indexOf(':')
      if (separator <= 0) {
        continue
      }
      headers[line.slice(0, separator).trim().toLowerCase()] = line.slice(separator + 1).trim()
    }
    if (!this.headersSeen && !('grpc-status' in headers)) {
      this.headersSeen = true
      return
    }
    const code = Number(headers['grpc-status'] ?? '2')
    let message = headers['grpc-message'] ?? ''
    try {
      message = decodeURIComponent(message)
    } catch {
      // ignore
    }
    this.status = { code, message }
    this.end(this.status)
  }
}
