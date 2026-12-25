import { Script } from "scripting"
import { defineFunction, defineHandle, owned, borrowed, pointer } from "FFI"
import { Navigation, NavigationStack, List, Section, Button, Text, Toolbar, ToolbarItem, ToolbarSpacer, HStack, VStack, Picker, Chart, LineChart, AreaChart, useObservable, useEffect } from "scripting"

// IOHID symbols are not part of the editor's built-in prototype catalog;
// the declarations below are based on the upstream MiniWatts C typedefs.
function cFunction(name: string, signature: any): any {
  return defineFunction(name as any, signature as any) as any
}

type Sensor = { name: string; kind: string; value: number }
type NetworkStats = { uploadBytes: number; downloadBytes: number; uploadBps: number; downloadBps: number; error?: string }
type SensorReadResult = { sensors: Sensor[]; error?: string; elapsedMs?: number; cpuUsage?: number; cpuUsageError?: string; network?: NetworkStats; snapshot?: DerivedSnapshot }
type MetricKey = "chargePower" | "batteryPower" | "batteryCurrent" | "cpuMax" | "cpuUsage" | "networkRateTotal"
type PipValueKey = "usbCurrent" | "usbVoltage" | "usbPower" | "wirelessPower" | "batteryCurrentLive" | "batteryVoltage" | "batteryPowerLive" | "batteryMax" | "cpuMaxLive" | "cpuUsageLive" | "nandMax" | "chargerIc" | "peakChargePower" | "peakBatteryPower" | "peakBatteryCurrent" | "peakCpuMax" | "networkUploadTotal" | "networkDownloadTotal" | "networkUploadRate" | "networkDownloadRate" | "networkCombinedRate"
type PipStyle = "rectangle" | "bar"
type PageSettings = { pip1: PipValueKey; pip2: PipValueKey; pip3: PipValueKey; pip4: PipValueKey; pip5: MetricKey; selectedMetric: MetricKey; refreshInterval: number; pipStyle: PipStyle; debug: boolean; pipStopDelayMs: number }
type Sample = { time: Date; values: Partial<Record<MetricKey, number>> }
type DerivedSnapshot = { usbCurrent?: Sensor; usbVoltage?: Sensor; wirelessCurrent?: Sensor; batteryCurrent?: Sensor; batteryVoltage?: Sensor; nandMax?: number; cpuMax?: number; batteryMax?: number; chargerIc?: Sensor; pipChargerIc?: Sensor; chargePower?: number; wirelessPower?: number; batteryPower?: number }
function deriveSnapshot(result: SensorReadResult): DerivedSnapshot {
  const byName = new Map<string, Sensor>()
  let cpuMax: number | undefined, batteryMax: number | undefined, nandMax: number | undefined
  let chargerIc: Sensor | undefined, pipChargerIc: Sensor | undefined
  for (const item of result.sensors) {
    byName.set(item.name, item)
    if (item.kind !== "temperature") continue
    if (/pmu/i.test(item.name) && !/tcal/i.test(item.name) && item.value >= 0 && (cpuMax == null || item.value > cpuMax)) cpuMax = item.value
    if (/battery|gas gauge/i.test(item.name) && (batteryMax == null || item.value > batteryMax)) batteryMax = item.value
    if (/nand/i.test(item.name) && (nandMax == null || item.value > nandMax)) nandMax = item.value
    if (/tq0d/i.test(item.name)) { chargerIc ??= item; pipChargerIc = item }
  }
  const find = (name: string) => byName.get(name)
  const usbCurrent = find("Charger IQ0u"), usbVoltage = find("Charger VQ0u")
  const wirelessCurrent = find("Charger IQ1u"), wirelessVoltage = find("Charger VQ1u")
  const batteryCurrent = find("Charger IQ0B"), batteryVoltage = find("PMU VP0u") || find("Charger VQ0l")
  return { usbCurrent, usbVoltage, wirelessCurrent, batteryCurrent, batteryVoltage, nandMax, cpuMax, batteryMax, chargerIc, pipChargerIc,
    chargePower: usbCurrent && usbVoltage ? usbCurrent.value * usbVoltage.value : undefined,
    wirelessPower: wirelessCurrent && wirelessVoltage ? wirelessCurrent.value * wirelessVoltage.value : undefined,
    batteryPower: batteryCurrent && batteryVoltage ? batteryCurrent.value * batteryVoltage.value : undefined }

}
const metricNames: Record<MetricKey, string> = { chargePower: "充电功率", batteryPower: "电池功率", batteryCurrent: "电池电流", cpuMax: "CPU 最高温度", cpuUsage: "CPU 使用率", networkRateTotal: "上下行总速率" }
const metricColors: Record<MetricKey, string> = { chargePower: "#59E680", batteryPower: "#66B8FF", batteryCurrent: "#FFD148", cpuMax: "#FF9947", cpuUsage: "#A78BFA", networkRateTotal: "#4DD0E1" }
const metricKeys: MetricKey[] = ["chargePower", "batteryPower", "batteryCurrent", "cpuMax", "cpuUsage", "networkRateTotal"]
const refreshIntervals = [200, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000]
const pipStopDelayOptions = [{ ms: 2_000, label: "2 秒" }, { ms: 10_000, label: "10 秒" }, { ms: 30_000, label: "30 秒" }, { ms: 3_600_000, label: "1 小时" }, { ms: 10_800_000, label: "3 小时" }, { ms: 21_600_000, label: "6 小时" }, { ms: 43_200_000, label: "12 小时" }, { ms: 86_400_000, label: "24 小时" }]
const networkUnits = ["B", "K", "M", "G", "T"]
const areaGradient = (hex: string) => {
  const r = parseInt(hex.slice(1, 3), 16), g = parseInt(hex.slice(3, 5), 16), b = parseInt(hex.slice(5, 7), 16)
  return { colors: [`rgba(${r},${g},${b},0)`, `rgba(${r},${g},${b},0.42)`], startPoint: "bottom" as const, endPoint: "top" as const }
}
const gradientCache = new Map<string, ReturnType<typeof areaGradient>>()
const cachedAreaGradient = (hex: string) => {
  let gradient = gradientCache.get(hex)
  if (!gradient) {
    gradient = areaGradient(hex)
    gradientCache.set(hex, gradient)
  }
  return gradient
}
const pipValueOptions: { key: PipValueKey; label: string }[] = [
  { key: "usbCurrent", label: "USB 电流" }, { key: "usbVoltage", label: "USB 电压" }, { key: "usbPower", label: "USB 功率" }, { key: "wirelessPower", label: "无线输入功率" },
  { key: "batteryCurrentLive", label: "电池电流" }, { key: "batteryVoltage", label: "电池电压" }, { key: "batteryPowerLive", label: "电池功率" }, { key: "batteryMax", label: "电池最高温度" },
  { key: "cpuMaxLive", label: "CPU 最高温度" }, { key: "cpuUsageLive", label: "系统 CPU 使用率" }, { key: "nandMax", label: "NAND 最高温度" }, { key: "chargerIc", label: "充电 IC 温度" },
  { key: "networkUploadTotal", label: "网络总上传量" }, { key: "networkDownloadTotal", label: "网络总下载量" }, { key: "networkUploadRate", label: "网络上传速度" }, { key: "networkDownloadRate", label: "网络下载速度" }, { key: "networkCombinedRate", label: "网络上下行总速率" },
  { key: "peakChargePower", label: "最近 60 次：充电功率最高" }, { key: "peakBatteryPower", label: "最近 60 次：电池功率最高" }, { key: "peakBatteryCurrent", label: "最近 60 次：电池电流最高" }, { key: "peakCpuMax", label: "最近 60 次：CPU 温度最高" }
]
const pipValueKeys = pipValueOptions.map(option => option.key)
const settingsStorageKey = "pageSettings"
const defaultPageSettings: PageSettings = { pip1: "usbCurrent", pip2: "usbVoltage", pip3: "usbPower", pip4: "batteryCurrentLive", pip5: "chargePower", selectedMetric: "chargePower", refreshInterval: 400, pipStyle: "rectangle", debug: false, pipStopDelayMs: 10_000 }
function normalizePageSettings(parsed: any): PageSettings {
  return {
    pip1: pipValueKeys.includes(parsed?.pip1) ? parsed.pip1 : defaultPageSettings.pip1,
    pip2: pipValueKeys.includes(parsed?.pip2) ? parsed.pip2 : defaultPageSettings.pip2,
    pip3: pipValueKeys.includes(parsed?.pip3) ? parsed.pip3 : defaultPageSettings.pip3,
    pip4: pipValueKeys.includes(parsed?.pip4) ? parsed.pip4 : defaultPageSettings.pip4,
    pip5: metricKeys.includes(parsed?.pip5) ? parsed.pip5 : metricKeys.includes(parsed?.pipRow2) ? parsed.pipRow2 : defaultPageSettings.pip5,
    selectedMetric: metricKeys.includes(parsed?.selectedMetric) ? parsed.selectedMetric : defaultPageSettings.selectedMetric,
    refreshInterval: refreshIntervals.includes(parsed?.refreshInterval) ? parsed.refreshInterval : defaultPageSettings.refreshInterval,
    pipStyle: parsed?.pipStyle === "bar" ? "bar" : defaultPageSettings.pipStyle,
    debug: parsed?.debug === true,
    pipStopDelayMs: pipStopDelayOptions.some(option => option.ms === parsed?.pipStopDelayMs) ? parsed.pipStopDelayMs : defaultPageSettings.pipStopDelayMs
  }
}
function loadPageSettings(): PageSettings {
  try {
    const stored = Storage.get<Partial<PageSettings>>(settingsStorageKey)
    return stored ? normalizePageSettings(stored) : defaultPageSettings
  } catch (error) {
    console.log(`设置读取失败：${String(error)}`)
    return defaultPageSettings
  }
}
function savePageSettings(settings: PageSettings) {
  try {
    if (!Storage.set(settingsStorageKey, settings)) console.log("设置保存失败：Storage.set 返回 false")
  } catch (error) { console.log(`设置保存失败：${String(error)}`) }
}
let cRuntimeAccessGranted: boolean | null = null
let pipSelectionDialogOpen = false
let previousCPUTicks: number[] | null = null
let lastValidCPUUsage: { value: number; time: number } | null = null
let previousNetwork: { upload: number; download: number; time: number } | null = null
let networkTotals = { upload: 0, download: 0 }
let networkStats: NetworkStats | undefined
let cachedPipValue = ""
let cachedPipData: PipData = {}
let debugLogging = false
function debugLog(message: string) {
  if (debugLogging) console.log(message)
}
let pendingPipExitTimer: ReturnType<typeof setTimeout> | undefined
let powerXStopBackgroundRefresh: (() => void) | undefined
let powerXRestartBackgroundRefresh: (() => void) | undefined
let powerXPipStopDelayMs = 10_000
function cancelPendingPipExit() {
  debugLog("[Power-X] cancel pending PiP exit")
  if (pendingPipExitTimer) {
    clearTimeout(pendingPipExitTimer)
    pendingPipExitTimer = undefined
  }
}
function schedulePendingPipExit(onExit: () => void, delayMs: number) {
  debugLog(`[Power-X] schedule PiP exit in ${delayMs} ms`)
  cancelPendingPipExit()
  pendingPipExitTimer = setTimeout(() => {
    pendingPipExitTimer = undefined
    debugLog("[Power-X] PiP exit timer fired")
    onExit()
  }, delayMs)
}

// Build FFI wrappers once instead of reconstructing them on every 900 ms sample.
const cfObject = defineHandle({ type: "pointer", release: "CFRelease", framework: "CoreFoundation" })
const cfArray = defineHandle({ type: "pointer", release: "CFRelease", framework: "CoreFoundation" })
const createClient = cFunction("IOHIDEventSystemClientCreate", { returns: cfObject, parameters: ["CFAllocatorRef"] })
const setMatching = cFunction("IOHIDEventSystemClientSetMatching", { returns: "void", parameters: [cfObject, cfObject] })
const copyServices = cFunction("IOHIDEventSystemClientCopyServices", { returns: cfArray, parameters: [cfObject] })
const arrayCount = cFunction("CFArrayGetCount", { returns: "CFIndex", parameters: [cfArray] })
const arrayValue = cFunction("CFArrayGetValueAtIndex", { returns: borrowed(cfObject, { owner: 0 }), parameters: [cfArray, "CFIndex"] })
const makeString = defineFunction("CFStringCreateWithCString", { returns: "CFStringRef", parameters: ["CFAllocatorRef", "cstring", "CFStringEncoding"] })
function propertyKey(name: string) {
  const key = makeString(null, name, 0x08000100)
  if (!key) throw new Error(`Cannot create property key: ${name}`)
  return key
}
const usagePageKey = propertyKey("PrimaryUsagePage")
const usageKey = propertyKey("PrimaryUsage")
const productKey = propertyKey("Product")
const copyProperty = cFunction("IOHIDServiceClientCopyProperty", { returns: owned("CFTypeRef"), parameters: [cfObject, "CFStringRef"] })
const copyEvent = cFunction("IOHIDServiceClientCopyEvent", { returns: cfObject, parameters: [cfObject, "int64_t", "int32_t", "int64_t"] })
const getFloat = cFunction("IOHIDEventGetFloatValue", { returns: "double", parameters: [cfObject, "int32_t"] })
// if_indextoname returns the caller-owned destination buffer, so model its result as borrowed from arg 1.
const interfaceNamePointer = pointer("uint8_t")
const ifIndexToName = defineFunction("if_indextoname", {
  returns: borrowed(interfaceNamePointer, { count: 16, owner: 1 }),
  parameters: ["uint32_t", interfaceNamePointer]
})

// sysctl(CTL_NET, PF_ROUTE, 0, AF_UNSPEC, NET_RT_IFLIST2, 0) returns RTM_IFINFO2 records.
const netSysctl = cFunction("sysctl", { returns: "int", parameters: [pointer("int32_t"), "uint32_t", pointer("uint8_t"), pointer("uint64_t"), pointer("uint8_t"), "uint64_t"] })
const int32Pointer = pointer("int32_t")
const networkSizePointer = pointer("uint64_t")
const networkBytesPointer = pointer("uint8_t")
const networkMib = [4, 17, 0, 0, 6, 0]
const machHostSelf = cFunction("mach_host_self", { returns: "int", parameters: [] })
const hostStatistics = cFunction("host_statistics", { returns: "int", parameters: ["int", "int", int32Pointer, int32Pointer] })

function readLE16(bytes: any, offset: number) { return bytes.read(offset) | (bytes.read(offset + 1) << 8) }
function readLE32(bytes: any, offset: number) { return (bytes.read(offset) | (bytes.read(offset + 1) << 8) | (bytes.read(offset + 2) << 16) | (bytes.read(offset + 3) << 24)) >>> 0 }
function readLE64(bytes: any, offset: number) { return readLE32(bytes, offset) + readLE32(bytes, offset + 4) * 0x1_0000_0000 }
function readNetworkTotals(): { upload: number; download: number } {
  const mib = int32Pointer.allocate(6), length = networkSizePointer.allocate(), nameBuffer = networkBytesPointer.allocate(16)
  let data: any
  try {
    // CTL_NET=4, PF_ROUTE=17, protocol=0, AF_UNSPEC=0, NET_RT_IFLIST2=6.
    ;networkMib.forEach((value, index) => mib.write(index, value))
    length.write(0, 0)
    if (netSysctl(mib, 6, null, length, null, 0) !== 0) throw new Error("sysctl 无法查询网络统计长度")
    const required = length.read(0)
    if (!Number.isSafeInteger(required) || required < 1 || required > 1_048_576) throw new Error(`NET_RT_IFLIST2 缓冲区长度异常：${required}`)
    data = networkBytesPointer.allocate(required)
    length.write(0, required)
    if (netSysctl(mib, 6, data, length, null, 0) !== 0) throw new Error("sysctl 读取 NET_RT_IFLIST2 失败")
    const actual = Math.min(length.read(0), required)
    let offset = 0, upload = 0, download = 0
    const interfaces = new Set<number>()
    while (offset + 4 <= actual) {
      const messageLength = readLE16(data, offset), messageType = data.read(offset + 3)
      if (messageLength < 4 || offset + messageLength > actual) break
      if (messageType === 18 && messageLength >= 152) { // RTM_IFINFO2 (32-byte header + 120-byte if_data64); ibytes/obytes are at message offsets 96/104
        const index = readLE16(data, offset + 12)
        if (!interfaces.has(index)) {
          interfaces.add(index)
          const returnedName = ifIndexToName(index, nameBuffer)
          let name = ""
          if (returnedName) {
            returnedName.dispose()
            for (let i = 0; i < 16; i++) {
              const byte = nameBuffer.read(i)
              if (byte === 0) break
              name += String.fromCharCode(byte)
            }
          }
          if (name && !/^(lo|utun|ipsec|gif|stf|bridge|awdl|llw|p2p)/i.test(name)) {
            download += readLE64(data, offset + 96)
            upload += readLE64(data, offset + 104)
          }
        }
      }
      offset += messageLength
    }
    if (!interfaces.size || !Number.isSafeInteger(upload) || !Number.isSafeInteger(download)) throw new Error("NET_RT_IFLIST2 未返回有效接口统计")
    return { upload, download }
  } finally { data?.dispose(); nameBuffer.dispose(); length.dispose(); mib.dispose() }
}
function sampleNetwork(): NetworkStats {
  const now = Date.now()
  try {
    const current = readNetworkTotals()
    let uploadBps = 0, downloadBps = 0
    if (previousNetwork) {
      const elapsed = (now - previousNetwork.time) / 1000
      const up = current.upload - previousNetwork.upload, down = current.download - previousNetwork.download
      const upRate = up / elapsed, downRate = down / elapsed
      if (elapsed > 0 && up >= 0 && down >= 0 && upRate <= 4_000_000_000 && downRate <= 4_000_000_000) {
        networkTotals.upload += up; networkTotals.download += down
        uploadBps = upRate; downloadBps = downRate
      }
    }
    previousNetwork = { ...current, time: now }
    networkStats = { uploadBytes: networkTotals.upload, downloadBytes: networkTotals.download, uploadBps, downloadBps }
  } catch (error) {
    networkStats = { uploadBytes: networkTotals.upload, downloadBytes: networkTotals.download, uploadBps: 0, downloadBps: 0, error: String(error) }
  }
  return networkStats
}
const networkBytesText = (bytes?: number) => {
  if (bytes == null || !Number.isFinite(bytes)) return "—"
  let value = bytes, unit = 0
  while (value >= 1000 && unit < networkUnits.length - 1) { value /= 1000; unit++ }
  return `${value.toFixed(unit || value === 0 ? 2 : 0)} ${networkUnits[unit]}`
}
const networkRateText = (rate?: number) => `${networkBytesText(rate)}/s`
const networkPipRateText = (rate?: number) => {
  if (rate == null || !Number.isFinite(rate)) return "—/s"
  let value = rate, unit = 0
  while (value >= 1000 && unit < networkUnits.length - 1) { value /= 1000; unit++ }
  return `${value.toFixed(unit ? 1 : value === 0 ? 2 : 0)} ${networkUnits[unit]}/s`
}

async function ensureCActiveAccess(): Promise<boolean> {
  if (cRuntimeAccessGranted === null) {
    const grants = await Script.requestAccess(["cRuntime"])
    cRuntimeAccessGranted = grants.includes("cRuntime")
  }
  return cRuntimeAccessGranted
}

function readSystemCPUUsage(): { usage?: number; error?: string } {
  try {
    const ticks = int32Pointer.allocate(4)
    const count = int32Pointer.allocate()
    try {
      count.write(0, 4) // HOST_CPU_LOAD_INFO_COUNT: user, system, idle, nice
      const status = hostStatistics(machHostSelf(), 3 /* HOST_CPU_LOAD_INFO */, ticks, count)
      if (status !== 0) return { error: `host_statistics 返回 ${status}` }
      if (count.read(0) < 4) return { error: `CPU tick 数量不足：${count.read(0)}` }
      const current = [0, 1, 2, 3].map(index => ticks.read(index) >>> 0)
      const previous = previousCPUTicks
      previousCPUTicks = current
      if (!previous) return { error: "正在建立 CPU tick 基线…" }
      const delta = current.map((value, index) => (value - previous[index] + 0x100000000)  % 0x100000000)
      const total = delta.reduce((sum, value) => sum + value, 0)
      if (total <= 0) return { error: "采样间隔内 CPU tick 无变化" }
      const busy = delta[0] + delta[1] + delta[3]
      return { usage: busy / total * 100 }
    } finally { ticks.dispose(); count.dispose() }
  } catch (error) {
    return { error: `Mach CPU 采样失败：${String(error)}` }
  }
}

function pipDemand(keys: PipValueKey[], curve: MetricKey) {
  const history = new Set<MetricKey>([curve])
  const names = new Set<string>()
  const temperatures: RegExp[] = []
  let cpu = curve === "cpuUsage", network = curve === "networkRateTotal"
  let liveBattery = false, batteryVoltage = false
  for (const key of new Set(keys)) {
    switch (key) {
      case "usbCurrent": names.add("Charger IQ0u"); break
      case "usbVoltage": names.add("Charger VQ0u"); break
      case "usbPower": names.add("Charger IQ0u").add("Charger VQ0u"); break
      case "wirelessPower": names.add("Charger IQ1u").add("Charger VQ1u"); break
      case "batteryCurrentLive": case "batteryPowerLive":
        liveBattery = true
        names.add("Charger IQ0B")
        if (key === "batteryPowerLive") batteryVoltage = true
        break
      case "batteryVoltage": batteryVoltage = true; break
      case "batteryMax": temperatures.push(/battery|gas gauge/i); break
      case "nandMax": temperatures.push(/nand/i); break
      case "chargerIc": temperatures.push(/tq0d/i); break
      case "cpuUsageLive": cpu = true; break
      case "peakChargePower": history.add("chargePower"); break
      case "peakBatteryPower": history.add("batteryPower"); break
      case "peakBatteryCurrent": history.add("batteryCurrent"); break
      case "peakCpuMax": history.add("cpuMax"); break
      case "cpuMaxLive": break
      default: network = true
    }
  }
  if (history.has("chargePower")) names.add("Charger IQ0u").add("Charger VQ0u")
  if (history.has("batteryCurrent") || history.has("batteryPower")) names.add("Charger IQ0B")
  if (batteryVoltage || history.has("batteryPower")) names.add("PMU VP0u")
  const pmu = keys.includes("cpuMaxLive") || history.has("cpuMax")
  const thermal = pmu || temperatures.length > 0
  const temperatureKinds = temperatures.map(pattern => pattern.source).sort()
  return { cpu, network, history, names, liveBattery, temperatureKinds, thermal, hid: thermal || names.size > 0,
    matchTemperature: (name: string) => (pmu && /pmu/i.test(name) && !/tcal/i.test(name)) || temperatures.some(pattern => pattern.test(name)) }
}
type Demand = ReturnType<typeof pipDemand>
function readHIDSensors(includeCPU: boolean, demand?: Demand): SensorReadResult {
  if (demand && !demand.hid) {
    const cpu = includeCPU ? readSystemCPUUsage() : {}
    return { sensors: [], snapshot: {}, cpuUsage: cpu.usage, cpuUsageError: cpu.error }
  }
  try {
    const client = createClient(null)
    if (!client) throw new Error("IOHIDEventSystemClientCreate returned null")
    try {
      const readings: Sensor[] = []

      function property(service: any, key: typeof usageKey): any {
        const value = copyProperty(service, key)
        if (!value) return null
        try { return value.toJS() } finally { value.dispose() }
      }

      // nil matching enumerates all services (MiniWatts uses nil for its full
      // inventory); filter the known pages/usages in JS to avoid unsupported CFDictionaryRef.
      setMatching(client, null)
      const services = copyServices(client)
      if (services) {
        try {
          // Keep indices, not borrowed service handles, for conditional dependencies.
          const deferred: { index: number; name: string; kind: string }[] = []
          let hasVoltage = false, rawCurrent: number | undefined, usb = 0, wireless = 0
          const readEvent = (service: any, eventType: number, kind: string, name?: string) => {
            const event = copyEvent(service, eventType, 0, 0)
            if (!event) return
            try {
              const value = getFloat(event, eventType << 16)
              if (!Number.isFinite(value)) return
              if (name === "PMU VP0u") hasVoltage = true
              else if (name === "Charger IQ0B") rawCurrent = value
              else if (name === "Charger IQ0u") usb = value
              else if (name === "Charger IQ1u") wireless = value
              readings.push({ name: name ?? String(property(service, productKey) ?? kind), kind, value })
            } finally { event.dispose() }
          }
          const count = arrayCount(services)
          for (let i = 0; i < count; i++) {
            const service = arrayValue(services, i)
            if (!service) continue
            try {
              const usagePage = Number(property(service, usagePageKey))
              if (usagePage !== 0xff08 && usagePage !== 0xff00) continue
              if (demand && !(usagePage === 0xff00 ? demand.thermal : demand.names.size)) continue
              const usage = Number(property(service, usageKey))
              let eventType = 0
              let kind = ""
              if (usagePage === 0xff08 && (usage === 2 || usage === 3)) {
                eventType = 25
                kind = usage === 2 ? "current" : "voltage"
              } else if (usagePage === 0xff00 && usage === 5) {
                eventType = 15
                kind = "temperature"
              } else {
                continue
              }

              if (!demand) { readEvent(service, eventType, kind); continue }
              const name = String(property(service, productKey) ?? kind)
              if (kind === "temperature" ? demand.matchTemperature(name) : demand.names.has(name)) {
                readEvent(service, eventType, kind, name)
              } else if ((name === "Charger VQ0l" && demand.names.has("PMU VP0u")) ||
                         (demand.liveBattery && (name === "Charger IQ0u" || name === "Charger IQ1u"))) {
                deferred.push({ index: i, name, kind })
              }
            } finally { service.dispose() }
          }
          if (deferred.length) {
            const checkInputs = rawCurrent === 0 && usb <= 0 && wireless <= 0
            for (const item of deferred) {
              if (item.name === "Charger VQ0l" ? hasVoltage : !checkInputs) continue
              const service = arrayValue(services, item.index)
              if (!service) continue
              try { readEvent(service, 25, item.kind, item.name) } finally { service.dispose() }
            }
          }
        } finally { services.dispose() }
      }

      const cpu = includeCPU ? readSystemCPUUsage() : {}
      const cpuFields = { cpuUsage: cpu.usage, cpuUsageError: cpu.error }
      const base = demand || readings.length ? { sensors: readings, ...cpuFields } : { sensors: [], error: "没有发现有效传感器读数。", ...cpuFields }
      return { ...base, snapshot: deriveSnapshot(base) }
    } finally { client.dispose() }
  } catch (error) {
    return { sensors: [], error: `IOHID 读取失败：${String(error)}` }
  }
}

type PipData = Record<string, [string, string, string, number[]?]>
function buildPipText(result: SensorReadResult, history: Sample[], keys: PipValueKey[], curve: MetricKey) {
  const data: PipData = {}
  if (result.error) {
    for (const key of [...keys, curve]) data[key] = [key.toUpperCase(), "—", "#8C8C8C"]
    return JSON.stringify(data)
  }
  const s = result.snapshot ?? deriveSnapshot(result)
  const { usbCurrent, usbVoltage, batteryVoltage: voltage, batteryCurrent: raw } = s
  const active = (usbCurrent?.value ?? 0) > 0 || (s.wirelessCurrent?.value ?? 0) > 0
  const current = !active && raw?.value === 0 ? undefined : raw
  const fmt = (sensor?: Sensor) => sensor ? `${sensor.value.toFixed(3)} ${sensor.kind === "current" ? "A" : "V"}` : "—"
  const temperature = (value?: number) => value == null ? "—" : `${value.toFixed(1)} °C`
  const watts = (value?: number) => value == null ? "—" : `${value.toFixed(2)} W`
  const peak = (key: MetricKey) => {
    let max: number | undefined
    for (let i = Math.max(0, history.length - 60); i < history.length; i++) {
      const value = history[i].values[key]
      if (value != null && Number.isFinite(value) && (max == null || value > max)) max = value
    }
    return max
  }
  const metricText = (key: MetricKey, value: number | undefined) => value == null ? "—" : key === "cpuUsage" ? `${value.toFixed(1)} %` : key === "networkRateTotal" ? networkRateText(value) : `${value.toFixed(key === "cpuMax" ? 1 : 2)}${key === "cpuMax" ? " °C" : key === "batteryCurrent" ? " A" : " W"}`
  const cell = (key: PipValueKey): PipData[string] => {
    switch (key) {
      case "usbCurrent": return ["USB CURRENT", fmt(usbCurrent), "#FFD148"]
      case "usbVoltage": return ["USB VOLTAGE", fmt(usbVoltage), "#66B8FF"]
      case "usbPower": return ["USB POWER", watts(s.chargePower), "#59E680"]
      case "wirelessPower": return ["WIRELESS", watts(s.wirelessPower), "#DB99FF"]
      case "batteryCurrentLive": return ["BATTERY CURRENT", current ? fmt(current) : "--", "#FFD148"]
      case "batteryVoltage": return ["BAT VOLT", fmt(voltage), "#66B8FF"]
      case "batteryPowerLive": return ["BATTERY POWER", current && s.batteryPower != null ? watts(s.batteryPower) : "--", "#59E680"]
      case "batteryMax": return ["BATTERY MAX", temperature(s.batteryMax), "#66E6E6"]
      case "cpuMaxLive": return ["CPU MAX", temperature(s.cpuMax), "#FF9947"]
      case "cpuUsageLive": return ["CPU USE", result.cpuUsage == null ? "--" : `${result.cpuUsage.toFixed(1)} %`, "#59E680"]
      case "networkUploadTotal": return ["NET UP TOTAL", networkBytesText(result.network?.uploadBytes), "#66B8FF"]
      case "networkDownloadTotal": return ["NET DOWN TOTAL", networkBytesText(result.network?.downloadBytes), "#59E680"]
      case "networkUploadRate": return ["NET UP/s", networkPipRateText(result.network?.uploadBps), "#66B8FF"]
      case "networkDownloadRate": return ["NET DOWN/s", networkPipRateText(result.network?.downloadBps), "#59E680"]
      case "networkCombinedRate": return ["NET TOTAL/s", networkPipRateText((result.network?.uploadBps ?? 0) + (result.network?.downloadBps ?? 0)), "#4DD0E1"]
      case "nandMax": return ["NAND MAX", temperature(s.nandMax), "#DB99FF"]
      case "chargerIc": return ["CHARGER IC", temperature(s.pipChargerIc?.value), "#DB99FF"]
      case "peakChargePower": return ["CHARGE MAX", metricText("chargePower", peak("chargePower")), metricColors.chargePower]
      case "peakBatteryPower": return ["BATTERY MAX", metricText("batteryPower", peak("batteryPower")), metricColors.batteryPower]
      case "peakBatteryCurrent": return ["CURRENT MAX", metricText("batteryCurrent", peak("batteryCurrent")), metricColors.batteryCurrent]
      case "peakCpuMax": return ["CPU MAX", metricText("cpuMax", peak("cpuMax")), metricColors.cpuMax]
    }
  }
  for (const key of keys) data[key] ??= cell(key)
  const points: number[] = []
  for (let i = Math.max(0, history.length - 32); i < history.length; i++) {
    const value = history[i].values[curve]
    if (value != null && Number.isFinite(value)) points.push(value)
  }
  // The graph only consumes the color and points.
  data[curve] = ["", "", metricColors[curve], points]
  return JSON.stringify(data)
}
function BatteryPip({ value, pip1, pip2, pip3, pip4, pip5, pipStyle, onPipStop }: { value: { value: string }; pip1: { value: PipValueKey }; pip2: { value: PipValueKey }; pip3: { value: PipValueKey }; pip4: { value: PipValueKey }; pip5: { value: MetricKey }; pipStyle: { value: PipStyle }; onPipStop: () => void }) {
  if (value.value !== cachedPipValue) {
    cachedPipValue = value.value
    try { cachedPipData = JSON.parse(value.value) as PipData } catch { cachedPipData = {} }
  }
  const data = cachedPipData
  const cell = (key: PipValueKey, width = 86, compact = false) => {
    const item = data[key] ?? ["—", "—", "#8C8C8C"]
    return <VStack spacing={compact ? 0 : 1} frame={{ width, height: compact ? 36 : 46 }}>
      <Text foregroundStyle="#8C8C8C" font={compact ? 6 : 9} bold lineLimit={1} minScaleFactor={0.7}>{item[0]}</Text>
      <Text foregroundStyle={item[2] as any} font={compact ? 9 : 15} fontWeight="bold" monospaced lineLimit={1} minScaleFactor={key === "networkUploadRate" || key === "networkDownloadRate" || key === "networkCombinedRate" ? 1 : 0.65}>{item[1]}</Text>
    </VStack>
  }
  const curveCell = (key: MetricKey, width = 170, compact = false) => {
    const color = data[key]?.[2] ?? "#8C8C8C"
    const points = data[key]?.[3] ?? []
    const gradient = cachedAreaGradient(color)
    return <HStack spacing={2} frame={{ width, height: compact ? 36 : 46 }}>
      {points.length > 1
        ? <Chart frame={{ width: compact ? width - 10 : 150, height: compact ? 20 : 30 }} offset={{ x: compact ? 0 : -5, y: compact ? 0 : 3 }} chartXAxis="hidden" chartYAxis="hidden" chartLegend="hidden"><AreaChart marks={points.map((point, index) => ({ label: String(index), value: point, foregroundStyle: gradient as any, interpolationMethod: "catmullRom" }))} /><LineChart marks={points.map((point, index) => ({ label: String(index), value: point, foregroundStyle: color as any, lineStyle: { lineWidth: 1.5 }, interpolationMethod: "catmullRom" }))} /></Chart>
        : <Text foregroundStyle="#777" font={9}>采集中…</Text>}
    </HStack>
  }
  return <VStack spacing={0} frame={{ width: 280, height: pipStyle.value === "bar" ? 29 : 112 }} background="black" onPipStop={onPipStop}>
    {pipStyle.value === "bar"
      ? <HStack spacing={2} frame={{ width: 280, height: 36 }}>{cell(pip1.value, 50, true)}{cell(pip2.value, 50, true)}{cell(pip3.value, 50, true)}{cell(pip4.value, 50, true)}{curveCell(pip5.value, 64, true)}</HStack>
      : <><HStack spacing={5} frame={{ width: 280, height: 44 }}>{cell(pip1.value)}{cell(pip2.value)}{cell(pip3.value)}</HStack><HStack spacing={4} frame={{ width: 280, height: 44 }}>{cell(pip4.value)}{curveCell(pip5.value)}</HStack></>}
  </VStack>
}
function LiveDashboard({ result, samples, selectedMetric }: { result: { value: SensorReadResult }; samples: { value: Sample[] }; selectedMetric: { value: MetricKey } }) {
  const snapshot = result.value.snapshot ?? deriveSnapshot(result.value)
  const { usbCurrent, usbVoltage, wirelessPower, batteryCurrent, batteryVoltage, nandMax, cpuMax, batteryMax, chargerIc } = snapshot
  const liveValues: Partial<Record<MetricKey, number>> = {
    chargePower: snapshot.chargePower,
    batteryPower: snapshot.batteryPower,
    batteryCurrent: batteryCurrent?.value,
    cpuMax,
    cpuUsage: result.value.cpuUsage,
    networkRateTotal: (result.value.network?.uploadBps ?? 0) + (result.value.network?.downloadBps ?? 0)
  }
  const chartSamples = samples.value.filter(sample => sample.values[selectedMetric.value] != null)
  const chartGradient = cachedAreaGradient(metricColors[selectedMetric.value])
   const metricCard = (title: string, value: string, color: string) => <VStack spacing={3} padding={{ horizontal: 5, vertical: 5 }} frame={{ maxWidth: "infinity", minHeight: 54 }} background="#23262D" clipShape={{ type: "rect", cornerRadius: 12 }}><Text foregroundStyle="#9BA3AE" font={9} bold lineLimit={1} minScaleFactor={0.75}>{title}</Text><Text foregroundStyle={color as any} font={12} fontWeight="bold" monospaced frame={{ maxWidth: "infinity" }} lineLimit={1} minScaleFactor={0.7}>{value}</Text></VStack>
  return <>
    <Section header={<HStack spacing={8}><Text font={14} bold>实时曲线 · 最近 60 次采样</Text><Text font={14} bold>{result.value.elapsedMs == null ? "—" : `${result.value.elapsedMs} ms`}</Text></HStack>}>
      <VStack spacing={6} padding={2}>
        <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }}>
          <Picker title="" value={selectedMetric as any}><Text tag="chargePower" font={13}>充电功率</Text><Text tag="batteryPower" font={13}>电池功率</Text><Text tag="batteryCurrent" font={13}>电池电流</Text><Text tag="cpuMax" font={13}>CPU 最高温度</Text><Text tag="cpuUsage" font={13}>CPU 使用率</Text><Text tag="networkRateTotal" font={13}>网络上下行总速率</Text></Picker>
          <Text foregroundStyle={metricColors[selectedMetric.value] as any} font={14} bold monospaced>{liveValues[selectedMetric.value] == null ? "暂无读数" : `${selectedMetric.value === "networkRateTotal" ? networkRateText(liveValues[selectedMetric.value]) : `${liveValues[selectedMetric.value]!.toFixed(selectedMetric.value === "cpuUsage" || selectedMetric.value === "cpuMax" ? 1 : 2)}${selectedMetric.value === "cpuUsage" ? " %" : selectedMetric.value === "cpuMax" ? " °C" : selectedMetric.value === "batteryCurrent" ? " A" : " W"}`}`}</Text>
        </HStack>
        <VStack spacing={3} padding={7}>
          {chartSamples.length > 1
            ? <Chart frame={{ height: 82 }} chartXAxis="hidden" chartYAxis={{ gridLine: { stroke: { lineWidth: 0.5, dash: [3, 3] } }, tick: { length: 3 }, valueLabel: false }} chartLegend="hidden"><AreaChart marks={chartSamples.map(sample => ({ label: sample.time, value: sample.values[selectedMetric.value]!, foregroundStyle: chartGradient as any, interpolationMethod: "catmullRom" }))} /><LineChart marks={chartSamples.map(sample => ({ label: sample.time, value: sample.values[selectedMetric.value]!, foregroundStyle: metricColors[selectedMetric.value] as any, lineStyle: { lineWidth: 2 }, interpolationMethod: "catmullRom" }))} /></Chart>
            : <Text foregroundStyle="#858B95" font={11}>正在收集曲线数据…</Text>}
        </VStack>
      </VStack>
    </Section>
    <Section header={<Text font={14} bold>设备数据</Text>}><VStack spacing={6}>
      <HStack frame={{ height: 2 }} />
      <HStack spacing={6}>{metricCard("USB 电流", usbCurrent ? `${usbCurrent.value.toFixed(3)} A` : "—", "#FFD148")}{metricCard("USB 电压", usbVoltage ? `${usbVoltage.value.toFixed(3)} V` : "—", "#66B8FF")}{metricCard("USB 功率", liveValues.chargePower == null ? "—" : `${liveValues.chargePower.toFixed(2)} W`, "#59E680")}{metricCard("无线输入", wirelessPower != null ? `${wirelessPower.toFixed(2)} W` : "—", "#DB99FF")}</HStack>
      <HStack spacing={6}>{metricCard("IOHID 电池电流", liveValues.batteryCurrent == null ? "—" : `${liveValues.batteryCurrent.toFixed(3)} A`, "#FFD148")}{metricCard("电池电压", batteryVoltage ? `${batteryVoltage.value.toFixed(3)} V` : "—", "#66B8FF")}{metricCard("电池功率", liveValues.batteryPower == null ? "—" : `${liveValues.batteryPower.toFixed(2)} W`, "#59E680")}{metricCard("电池最高温度", batteryMax == null ? "—" : `${batteryMax.toFixed(1)} °C`, "#FF9947")}</HStack>
      <HStack spacing={6}>{metricCard("CPU 最高温度", cpuMax == null ? "—" : `${cpuMax.toFixed(1)} °C`, "#FF9947")}{metricCard("系统 CPU 使用率", result.value.cpuUsage == null ? "--" : `${result.value.cpuUsage.toFixed(1)} %`, "#59E680")}{metricCard("NAND", nandMax != null ? `${nandMax.toFixed(1)} °C` : "—", "#DB99FF")}{metricCard("充电 IC", chargerIc ? `${chargerIc.value.toFixed(1)} °C` : "—", "#DB99FF")}</HStack>

       <HStack spacing={6}>{metricCard("总上传", networkBytesText(result.value.network?.uploadBytes), "#66B8FF")}{metricCard("上传速度", networkRateText(result.value.network?.uploadBps), "#66B8FF")}{metricCard("总下载", networkBytesText(result.value.network?.downloadBytes), "#59E680")}{metricCard("下载速度", networkRateText(result.value.network?.downloadBps), "#59E680")}</HStack>
       {result.value.network?.error ? <Text foregroundStyle="#FF9947" font={10}>{`网络统计不可用：${result.value.network.error}`}</Text> : null}
       <HStack frame={{ height: 2 }} />
    </VStack></Section>
  </>
}
function DevicePage() {
  const dismiss = Navigation.useDismiss(), settings = loadPageSettings()
  const result = useObservable<SensorReadResult>({ sensors: [] })
  const pipText = useObservable("正在读取传感器…")
  const pipPresented = useObservable(false)
  const closing = useObservable(false)
  const pip1 = useObservable<PipValueKey>(settings.pip1), pip2 = useObservable<PipValueKey>(settings.pip2), pip3 = useObservable<PipValueKey>(settings.pip3), pip4 = useObservable<PipValueKey>(settings.pip4), pip5 = useObservable<MetricKey>(settings.pip5)
  const selectedMetric = useObservable<MetricKey>(settings.selectedMetric)
  const samples = useObservable<Sample[]>([])
  const refreshInterval = useObservable<number>(settings.refreshInterval)
  const pipStyle = useObservable<PipStyle>(settings.pipStyle)
  const debug = useObservable(settings.debug)
  const pipStopDelayMs = useObservable(settings.pipStopDelayMs)
  powerXPipStopDelayMs = pipStopDelayMs.value
  debugLogging = debug.value
  const publishLatestPip = (latest = result.value, history = samples.value) => {
    if (pipSelectionDialogOpen || closing.value || !history.length) return
    const text = buildPipText(latest, history, [pip1.value, pip2.value, pip3.value, pip4.value], pip5.value)
    if (text !== pipText.value) pipText.setValue(text)
  }
  const choosePipValue = async (title: string, setting: { value: PipValueKey; setValue: (value: PipValueKey) => void }) => {
    pipSelectionDialogOpen = true
    try {
      const selected = await Dialog.actionSheet({ title, actions: pipValueOptions.map(option => ({ label: option.label })) })
      if (selected != null) setting.setValue(pipValueOptions[selected].key)
    } finally { pipSelectionDialogOpen = false; if (pipPresented.value) publishLatestPip(); powerXRestartBackgroundRefresh?.() }
  }
  const choosePipCurve = async () => {
    pipSelectionDialogOpen = true
    try {
      const selected = await Dialog.actionSheet({ title: "位置 5（曲线）", actions: metricKeys.map(key => ({ label: `${metricNames[key]}曲线` })) })
      if (selected != null) pip5.setValue(metricKeys[selected])
    } finally { pipSelectionDialogOpen = false; if (pipPresented.value) publishLatestPip(); powerXRestartBackgroundRefresh?.() }
  }
  const chooseRefreshInterval = async () => {
    pipSelectionDialogOpen = true
    try {
      const selected = await Dialog.actionSheet({ title: "刷新时间", actions: refreshIntervals.map(ms => ({ label: `${ms} ms` })) })
      if (selected != null) refreshInterval.setValue(refreshIntervals[selected])
    } finally { pipSelectionDialogOpen = false; if (pipPresented.value) publishLatestPip() }
  }
  const choosePipStopDelay = async () => {
    pipSelectionDialogOpen = true
    try {
      const selected = await Dialog.actionSheet({ title: "PiP 关闭后退出后台", actions: pipStopDelayOptions.map(option => ({ label: option.label })) })
      if (selected != null) {
        const delayMs = pipStopDelayOptions[selected].ms
        powerXPipStopDelayMs = delayMs
        pipStopDelayMs.setValue(delayMs)
      }
    } finally { pipSelectionDialogOpen = false; if (pipPresented.value) publishLatestPip() }
  }
  const choosePipStyle = async () => {
    pipSelectionDialogOpen = true
    try {
      const options: { key: PipStyle; label: string }[] = [{ key: "rectangle", label: "矩形" }, { key: "bar", label: "条形" }]
      const selected = await Dialog.actionSheet({ title: "PiP 样式", actions: options.map(option => ({ label: option.label })) })
      if (selected != null) pipStyle.setValue(options[selected].key)
    } finally { pipSelectionDialogOpen = false; if (pipPresented.value) publishLatestPip() }
  }
  useEffect(() => {
    let dead = false, stopped = false, timer: ReturnType<typeof setTimeout> | undefined
    let pipUpdateTimer: ReturnType<typeof setTimeout> | undefined
    let busy = false, firstRead = true, sampleCount = 0
    const stop = () => {
      debugLog(`[Power-X] stop requested: dead=${dead}, stopped=${stopped}, busy=${busy}`)
      if (dead) return
      dead = true
      stopped = true
      if (timer) {
        clearTimeout(timer)
        timer = undefined
      }
      if (pipUpdateTimer) {
        clearTimeout(pipUpdateTimer)
        pipUpdateTimer = undefined
      }
      closing.setValue(true)
      pipPresented.setValue(false)
      dismiss()
      setTimeout(() => Script.exit(), 300)
    }
    let latest = result.value, history = samples.value
    let generation = 0, demand: Demand | undefined, currentDependencyKey = ""
    const restart = () => {
      if (dead || closing.value) return
      const minimized = Script.isMinimized()
      const pause = minimized && !pipPresented.value && !firstRead
      const nextDemand = minimized ? pipDemand([pip1.value, pip2.value, pip3.value, pip4.value], pip5.value) : undefined
      const dependencyKey = minimized ? JSON.stringify([pause, nextDemand?.cpu, nextDemand?.network, [...(nextDemand?.history ?? [])].sort(), [...(nextDemand?.names ?? [])].sort(), nextDemand?.thermal, nextDemand?.liveBattery, nextDemand?.temperatureKinds]) : "foreground"
      if (dependencyKey === currentDependencyKey) return
      currentDependencyKey = dependencyKey
      generation++
      stopped = pause
      demand = nextDemand
      if (minimized && !nextDemand?.network) {
        // System counters continue while minimized; drop the baseline so resume
        // does not add traffic from a period that Power-X did not sample.
        previousNetwork = null
      }
      if (timer) clearTimeout(timer)
      if (pipUpdateTimer) clearTimeout(pipUpdateTimer)
      if (stopped || (demand && !demand.cpu)) {
        previousCPUTicks = null
        lastValidCPUUsage = null
      }
      sampleCount = 0
      if (!stopped && !busy) void refresh()
    }
    powerXStopBackgroundRefresh = stop
    powerXRestartBackgroundRefresh = restart
    const schedulePipUpdate = (errorText?: string) => {
      if (pipUpdateTimer) clearTimeout(pipUpdateTimer)
      pipUpdateTimer = setTimeout(() => {
        pipUpdateTimer = undefined
        if (dead || closing.value || (!firstRead && !pipPresented.value)) return
        if (errorText && !pipSelectionDialogOpen) pipText.setValue(errorText)
        else publishLatestPip(latest, history)
        if (firstRead) { firstRead = false; pipPresented.setValue(true) }
      }, 30)
    }
    const refresh = async () => {
      if (dead || stopped || busy) return
      debugLog(`[Power-X] refresh start: sample=${sampleCount + 1}`)
      busy = true
      const version = generation, plan = demand
      try {
        const readStartedAt = Date.now()
        const hasAccess = await ensureCActiveAccess()
        if (dead || version !== generation) return
        sampleCount += 1
        const sampleLightweightMetrics = sampleCount === 1 || sampleCount % 2 === 0
        const includeCPU = sampleLightweightMetrics && (!plan || plan.cpu)
        const next: SensorReadResult = !hasAccess
          ? { sensors: [], error: "未获 cRuntime / FFI 授权，未调用传感器 API。" }
          : plan && !plan.hid && !includeCPU ? { sensors: [], snapshot: {} }
          : await Thread.runInBackground(() => readHIDSensors(includeCPU, plan))
        if (dead || version !== generation) return
        const cpuSampleTime = Date.now()
        if (plan && !plan.cpu) {
          lastValidCPUUsage = null
        } else if (next.cpuUsage != null && Number.isFinite(next.cpuUsage)) {
          lastValidCPUUsage = { value: next.cpuUsage, time: cpuSampleTime }
        } else if (lastValidCPUUsage && cpuSampleTime - lastValidCPUUsage.time <= 3000) {
          next.cpuUsage = lastValidCPUUsage.value
        } else {
          lastValidCPUUsage = null
          next.cpuUsage = undefined
        }
        if (hasAccess && (!plan || plan.network)) {
          next.network = sampleLightweightMetrics || !networkStats ? sampleNetwork() : networkStats
        }
        next.elapsedMs = Date.now() - readStartedAt
        if (!dead) {
          next.snapshot = next.snapshot ?? deriveSnapshot(next)
          const snapshot = next.snapshot
          const values: Sample["values"] = {}
          for (const key of plan?.history ?? metricKeys) {
            switch (key) {
              case "batteryCurrent": values[key] = snapshot.batteryCurrent?.value; break
              case "cpuUsage": values[key] = next.cpuUsage; break
              case "networkRateTotal": values[key] = (next.network?.uploadBps ?? 0) + (next.network?.downloadBps ?? 0); break
              default: values[key] = snapshot[key]
            }
          }
          latest = next
          history = history.slice(history.length >= 60 ? 1 : 0)
          history.push({ time: new Date(), values })
          if (!plan) {
            result.setValue(next)
            samples.setValue(history)
          }
          if (pipPresented.value || firstRead) schedulePipUpdate()
        }
      } catch (e) {
        if (!dead && version === generation) schedulePipUpdate(`读取失败\n${String(e)}`)
      } finally {
        busy = false
        if (!dead && !stopped) timer = setTimeout(refresh, version === generation ? refreshInterval.value : 0)
        else debugLog(`[Power-X] refresh loop stopped: dead=${dead}, stopped=${stopped}`)
      }
    }
    const removeMinimize = Script.onMinimize(restart)
    const removeResume = Script.onResume(() => restart())
    restart()
    return () => {
      dead = true
      removeMinimize()
      removeResume()
      cancelPendingPipExit()
      if (powerXStopBackgroundRefresh === stop) powerXStopBackgroundRefresh = undefined
      if (powerXRestartBackgroundRefresh === restart) powerXRestartBackgroundRefresh = undefined
      if (timer) clearTimeout(timer)
      if (pipUpdateTimer) clearTimeout(pipUpdateTimer)
    }
  }, [])
  useEffect(() => {
    const timer = setTimeout(() => savePageSettings({ pip1: pip1.value, pip2: pip2.value, pip3: pip3.value, pip4: pip4.value, pip5: pip5.value, selectedMetric: selectedMetric.value, refreshInterval: refreshInterval.value, pipStyle: pipStyle.value, debug: debug.value, pipStopDelayMs: pipStopDelayMs.value }), 250)
    return () => clearTimeout(timer)
  }, [pip1.value, pip2.value, pip3.value, pip4.value, pip5.value, selectedMetric.value, refreshInterval.value, pipStyle.value, debug.value, pipStopDelayMs.value])
  const pipSettingsSection = <Section header={<Text font={14}>PiP 内容（上排 1–3，下排 4–5）</Text>}>
    {[{ title: "位置 1", state: pip1 }, { title: "位置 2", state: pip2 }, { title: "位置 3", state: pip3 }, { title: "位置 4", state: pip4 }].map(({ title, state }) => <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect" onTapGesture={() => { void choosePipValue(title, state) }}><Text font={14}>{title}</Text><Text font={14} foregroundStyle="#8C8C8C">{pipValueOptions.find(option => option.key === state.value)?.label ?? "选择内容"}</Text></HStack>)}
    <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect" onTapGesture={() => { void choosePipCurve() }}><Text font={14}>位置 5（曲线）</Text><Text font={14} foregroundStyle="#8C8C8C">{metricNames[pip5.value]}曲线</Text></HStack>
    <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect" onTapGesture={() => { void chooseRefreshInterval() }}><Text font={14}>刷新时间</Text><Text font={14} foregroundStyle="#8C8C8C">{refreshInterval.value} ms</Text></HStack>
     <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect" onTapGesture={() => { void choosePipStyle() }}><Text font={14}>PiP 样式</Text><Text font={14} foregroundStyle="#8C8C8C">{pipStyle.value === "bar" ? "条形" : "矩形"}</Text></HStack>
     <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect" onTapGesture={() => debug.setValue(!debug.value)}><Text font={14}>Debug 日志</Text><Text font={14} foregroundStyle="#8C8C8C">{debug.value ? "开" : "关"}</Text></HStack>
     <HStack spacing={8} frame={{ maxWidth: "infinity", alignment: "leading" }} contentShape="rect" onTapGesture={() => { void choosePipStopDelay() }}><Text font={14}>PiP 关闭后退出后台</Text><Text font={14} foregroundStyle="#8C8C8C">{pipStopDelayOptions.find(option => option.ms === pipStopDelayMs.value)?.label ?? "10 秒"}</Text></HStack>
  </Section>
  return <NavigationStack><List scrollDisabled={false} navigationTitle="设备状态" navigationBarTitleDisplayMode="inline" toolbar={
    <Toolbar>
      <ToolbarSpacer placement="bottomBar" sizing="flexible" />
      <ToolbarItem placement="bottomBar">
        <Button action={() => { closing.setValue(true); pipPresented.setValue(false); setTimeout(() => dismiss(), 40) }}><Text font={16} bold>关闭</Text></Button>
      </ToolbarItem>
      <ToolbarSpacer placement="bottomBar" sizing="fixed" />
      <ToolbarItem placement="bottomBar">
        <Button action={() => { void Script.minimize() }}><Text font={16} bold>最小化</Text></Button>
      </ToolbarItem>
      <ToolbarSpacer placement="bottomBar" sizing="fixed" />
      <ToolbarItem placement="bottomBar">
        <Button action={() => { if (!pipPresented.value) { cancelPendingPipExit(); publishLatestPip(); powerXRestartBackgroundRefresh?.() } pipPresented.setValue(!pipPresented.value) }}><Text font={16} bold>{pipPresented.value ? "停止 PiP" : "启动 PiP"}</Text></Button>
      </ToolbarItem>
      <ToolbarSpacer placement="bottomBar" sizing="flexible" />
    </Toolbar>
  } pip={{ isPresented: pipPresented, maximumUpdatesPerSecond: 2, content: <BatteryPip value={pipText} pip1={pip1} pip2={pip2} pip3={pip3} pip4={pip4} pip5={pip5} pipStyle={pipStyle} onPipStop={() => { debugLog(`[Power-X] onPipStop: closing=${closing.value}`); if (!closing.value) { pipPresented.setValue(false); powerXRestartBackgroundRefresh?.(); schedulePendingPipExit(() => powerXStopBackgroundRefresh?.(), powerXPipStopDelayMs) } }} /> }}>
    <LiveDashboard result={result} samples={samples} selectedMetric={selectedMetric} />
    {pipSettingsSection}
  </List></NavigationStack>
}
async function main() { await Navigation.present({ element: <DevicePage />, modalPresentationStyle: "fullScreen", swipeBackBehavior: "dismiss" }); Script.exit() }
main().catch(error => Script.exit(`脚本错误：${String(error)}`))
