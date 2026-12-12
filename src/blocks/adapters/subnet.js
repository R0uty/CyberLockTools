import { calculateSubnet } from '../../utils/subnetCalculator.js'

// One label per key of calculateSubnet's result, using the page's wording where it has one.
const LABELS = {
  inputIP: 'Input IP',
  prefix: 'Prefix Length',
  networkAddress: 'Network Address',
  broadcastAddress: 'Broadcast Address',
  subnetMask: 'Subnet Mask',
  wildcardMask: 'Wildcard Mask',
  firstHost: 'First Usable Host',
  lastHost: 'Last Usable Host',
  totalHosts: 'Total Addresses',
  usableHosts: 'Usable Hosts',
  ipClass: 'IP Class',
  isPrivate: 'Private Range',
  binaryMask: 'Binary Mask',
  binaryIP: 'Binary IP',
}

function value(key, v) {
  if (key === 'prefix') return `/${v}`
  if (key === 'isPrivate') return v ? 'Yes (RFC 1918 / Loopback)' : 'No (Public)'
  return String(v)
}

export default {
  slug: 'subnet',
  fields: [{ name: 'cidr', label: 'CIDR Notation', kind: 'text' }],
  defaults: { cidr: '' },
  run({ cidr }) {
    const text = String(cidr).trim()
    if (!text) return { output: '' }
    const result = calculateSubnet(text)
    if (result.error) return { error: result.error }
    const lines = Object.keys(result)
      .filter((key) => key !== 'error')
      .map((key) => `${LABELS[key] ?? key}: ${value(key, result[key])}`)
    return { output: lines.join('\n') }
  },
}
