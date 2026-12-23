// sing-box 后端的连接组装:订阅 gRPC SubscribeConnections,把 protobuf 事件
// 维护成活跃连接表,并产出驱动层统一的 ConnectionsPayload。
// 瞬时速率由 assembly/connections 的门面按访问器 diff 求得,这里只负责活跃表与
// 「本拍新关闭」增量。
import { getSingboxClient } from '@/api/singbox/client'
import { createBatcher } from '@/api/singbox/streams'
import { subscribeStream } from '@/api/singbox/subscriptions'
import { PROXY_TYPE } from '@/constant'
import {
  ConnectionEventType,
  type ConnectionEvents,
  type Connection as PbConnection,
} from '@/gen/daemon/started_service_pb'
import type { Connection } from '@/types'
import { shallowRef } from 'vue'
import type { ConnectionAccessor, ConnectionsPayload, Stream } from '../driver/types'

const asSingbox = (connection: Connection) => connection as PbConnection

// 拆分 "ip:port" / "[ipv6]:port"，兼容无端口的裸 IPv6 地址。
const splitHostPort = (value: string): [string, string] => {
  if (!value) return ['', '']
  if (value.startsWith('[')) {
    const closeBracket = value.indexOf(']')
    if (closeBracket === -1) return [value, '']
    const host = value.slice(1, closeBracket)
    const rest = value.slice(closeBracket + 1)
    return rest.startsWith(':') ? [host, rest.slice(1)] : [host, '']
  }

  const firstColon = value.indexOf(':')
  if (firstColon === -1) return [value, '']
  const lastColon = value.lastIndexOf(':')
  if (firstColon !== lastColon) return [value, '']

  return [value.slice(0, lastColon), value.slice(lastColon + 1)]
}

const getNetwork = (c: PbConnection) => {
  const [, destinationPort] = splitHostPort(c.destination)

  if ((destinationPort === '443' || c.domain) && c.network === 'udp') {
    return 'quic'
  }

  return c.network
}

const getHostname = (c: PbConnection) => c.domain || splitHostPort(c.destination)[0]

export const connectionAccessor: ConnectionAccessor = {
  chains: (connection) => {
    const c = asSingbox(connection)

    return c.chainList.length ? c.chainList : [c.outbound].filter(Boolean)
  },
  download: (connection) => Number(asSingbox(connection).downlinkTotal),
  upload: (connection) => Number(asSingbox(connection).uplinkTotal),
  start: (connection) => Number(asSingbox(connection).createdAt),
  rule: (connection) => asSingbox(connection).rule,
  rulePayload: () => '',
  sourceIP: (connection) => splitHostPort(asSingbox(connection).source)[0],
  sourcePort: (connection) => splitHostPort(asSingbox(connection).source)[1],
  network: (connection) => getNetwork(asSingbox(connection)),
  networkType: (connection) => {
    const c = asSingbox(connection)

    return `${c.inboundType} | ${getNetwork(c)}`
  },
  hostname: (connection) => getHostname(asSingbox(connection)),
  host: (connection) => {
    const c = asSingbox(connection)
    const [, destinationPort] = splitHostPort(c.destination)
    const host = getHostname(c)

    if (!destinationPort) return host
    if (host.includes(':')) {
      return `[${host}]:${destinationPort}`
    }
    return `${host}:${destinationPort}`
  },
  process: (connection) => {
    const processInfo = asSingbox(connection).processInfo
    const processPath = processInfo?.processPath ?? ''

    return processInfo?.packageNames[0] || processPath.replace(/^.*[/\\](.*)$/, '$1') || '-'
  },
  destination: (connection) => {
    const c = asSingbox(connection)

    return splitHostPort(c.destination)[0] || c.domain
  },
  inboundUser: (connection) => {
    const c = asSingbox(connection)

    return c.user || c.inbound || '-'
  },
  sniffHost: (connection) => asSingbox(connection).domain,
  remoteAddress: (connection) => asSingbox(connection).destination,
  // sing-box 没有 clash 那套 chains/type 推断,最终出站就是 outboundType。
  isDirect: (connection) => asSingbox(connection).outboundType.toLowerCase() === PROXY_TYPE.Direct,
  smartBlock: () => undefined,
  protocol: (connection) => asSingbox(connection).protocol,
  outboundType: (connection) => asSingbox(connection).outboundType,
  fromOutbound: (connection) => asSingbox(connection).fromOutbound,
}

export const subscribeConnections = (): Stream<ConnectionsPayload> => {
  const data = shallowRef<ConnectionsPayload>()

  // 活跃连接表。每次变更都整体替换条目(immutable),不就地改写。
  const conns = new Map<string, Connection>()
  // 本窗口新关闭的连接,emit 时随快照一并产出。
  let newlyClosed: Connection[] = []
  let pendingReset = false

  // 把一个连接归入「本拍新关闭」并从活跃表移除。NEW/UPDATE/CLOSED 任意事件携带的连接,只要
  // closedAt > 0(初始快照里夹带的历史已关闭连接、或最终关闭快照)都走这里,避免遗留在活跃表。
  const close = (id: string, base?: PbConnection | Connection) => {
    const c = base ?? conns.get(id)
    conns.delete(id)
    if (c) newlyClosed.push(c as Connection)
  }

  const batcher = createBatcher<ConnectionEvents>((batch) => {
    for (const msg of batch) {
      if (msg.reset) {
        conns.clear()
        newlyClosed = []
        pendingReset = true
      }
      for (const event of msg.events) {
        switch (event.type) {
          case ConnectionEventType.CONNECTION_EVENT_NEW:
            // 初始快照可能把已关闭连接也当 NEW 下发(closedAt > 0),这类不进活跃表,直接归 closed。
            if (event.connection) {
              if (event.connection.closedAt > 0n) close(event.id, event.connection)
              else conns.set(event.id, event.connection as Connection)
            }
            break
          case ConnectionEventType.CONNECTION_EVENT_UPDATE: {
            if (event.connection) {
              if (event.connection.closedAt > 0n) close(event.id, event.connection)
              else conns.set(event.id, event.connection as Connection)
            } else {
              // 仅 delta:沿用上次的连接,累加总量 —— 门面按访问器 diff 求瞬时速率。
              const prev = conns.get(event.id)
              if (prev) {
                const s = asSingbox(prev)
                conns.set(event.id, {
                  ...prev,
                  uplinkTotal: s.uplinkTotal + event.uplinkDelta,
                  downlinkTotal: s.downlinkTotal + event.downlinkDelta,
                } as Connection)
              }
            }
            break
          }
          case ConnectionEventType.CONNECTION_EVENT_CLOSED: {
            // CLOSED 可能带最终连接快照(最终流量、closedAt);否则回退到活跃表内现有数据。
            // 同窗口内 NEW+CLOSED 的短连接也能在此被收入 closed,不丢失。
            close(event.id, event.connection)
            break
          }
        }
      }
    }
    data.value = {
      connections: Array.from(conns.values()),
      closed: newlyClosed,
      reset: pendingReset,
    }
    newlyClosed = []
    pendingReset = false
  })

  const handle = subscribeStream<ConnectionEvents>('connections', (msg) => {
    batcher.push(msg)
  })

  return {
    data,
    close: () => {
      batcher.clear()
      handle.close()
    },
  }
}

export const disconnect = async (id: string) => {
  const client = getSingboxClient()?.client
  if (!client) return
  await client.closeConnection({ id })
}

export const disconnectAll = async () => {
  const client = getSingboxClient()?.client
  if (!client) return
  await client.closeAllConnections({})
}
