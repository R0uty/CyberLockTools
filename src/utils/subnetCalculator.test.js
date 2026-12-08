import { describe, expect, it } from 'vitest'
import { COMMON_SUBNETS, calculateSubnet } from './subnetCalculator'

describe('subnetCalculator utilities', () => {
  it('calculates a /24 subnet', () => {
    const result = calculateSubnet('192.168.1.0/24')
    expect(result.error).toBeNull()
    expect(result.networkAddress).toBe('192.168.1.0')
    expect(result.broadcastAddress).toBe('192.168.1.255')
    expect(result.firstHost).toBe('192.168.1.1')
    expect(result.lastHost).toBe('192.168.1.254')
    expect(result.usableHosts).toBe(254)
    expect(result.totalHosts).toBe(256)
    expect(result.prefix).toBe(24)
    expect(result.ipClass).toBe('C')
    expect(result.isPrivate).toBe(true)
  })

  it('calculates a public /8 network', () => {
    const result = calculateSubnet('8.8.8.0/24')
    expect(result.error).toBeNull()
    expect(result.isPrivate).toBe(false)
    expect(result.ipClass).toBe('A')
  })

  it('handles /32 and /31 prefixes', () => {
    const single = calculateSubnet('10.0.0.1/32')
    expect(single.usableHosts).toBe(1)
    expect(single.firstHost).toBe('10.0.0.1')

    const pair = calculateSubnet('10.0.0.0/31')
    expect(pair.usableHosts).toBe(2)
  })

  it('emits the wildcard mask and binary forms', () => {
    const result = calculateSubnet('192.168.1.0/24')
    expect(result.wildcardMask).toBe('0.0.0.255')
    expect(result.subnetMask).toBe('255.255.255.0')
    expect(result.binaryMask).toContain('11111111')
  })

  it('rejects invalid CIDR input', () => {
    expect(calculateSubnet('192.168.1.0').error).toContain('valid CIDR')
    expect(calculateSubnet('192.168.1.0/50').error).toContain('between 0 and 32')
    expect(calculateSubnet('192.168.1/24').error).toContain('exactly 4 octets')
    expect(calculateSubnet('192.168.1.999/24').error).toContain('between 0 and 255')
  })

  it('provides common subnet presets', () => {
    expect(COMMON_SUBNETS.length).toBeGreaterThan(0)
    expect(COMMON_SUBNETS[0].cidr).toBe('192.168.1.0/24')
  })
})