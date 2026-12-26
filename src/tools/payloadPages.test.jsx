/* @vitest-environment jsdom */

import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import XSSGenerator from './XSSGenerator'
import XXEGenerator from './XXEGenerator'
import SSRFGenerator from './SSRFGenerator'
import SQLInjectionGenerator from './SQLInjectionGenerator'
import NoSQLInjectionGenerator from './NoSQLInjectionGenerator'
import GraphQLInjectionGenerator from './GraphQLInjectionGenerator'
import SSTIGenerator from './SSTIGenerator'
import CommandInjectionGenerator from './CommandInjectionGenerator'
import HTTPParameterPollutionGenerator from './HTTPParameterPollutionGenerator'
import LDAPInjectionGenerator from './LDAPInjectionGenerator'
import PathTraversalGenerator from './PathTraversalGenerator'
import ReverseShellGenerator from './ReverseShellGenerator'

const writeText = vi.fn(() => Promise.resolve())
beforeEach(() => {
  writeText.mockClear()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
})
afterEach(cleanup)

const choose = (value) => {
  const select = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === value))
  fireEvent.change(select, { target: { value } })
}
const press = (name) => fireEvent.click(screen.getAllByRole('button', { name })[0])

// Opens one risky payload on each page. The last value is part of the payload that must be copied.
const PAGES = [
  ['XSS', XSSGenerator, () => { press(/^Stored XSS Payloads/); press(/^Blind XSS callback/) }, '{CALLBACK_HOST}'],
  ['XXE', XXEGenerator, () => { choose('Code Execution'); press(/^XXE to Command/); press(/^PHP expect/) }, 'expect://id'],
  ['SSRF', SSRFGenerator, () => { press(/^Cloud Metadata/); press(/^AWS IMDSv1 - Credentials/) }, '169.254.169.254'],
  ['SQL', SQLInjectionGenerator, () => { press('Stacked Queries'); press(/^Update Your Own/) }, 'UPDATE users'],
  ['NoSQL', NoSQLInjectionGenerator, () => { press('Update Operator Abuse'); press(/destructive/) }, '$unset'],
  ['GraphQL', GraphQLInjectionGenerator, () => { press('Mutation Attacks'); press(/^Delete a Test Record/) }, 'deleteUser'],
  ['SSTI', SSTIGenerator, () => { press(/^High-risk object access/); press(/^OS command chain/) }, 'popen'],
  ['Command', CommandInjectionGenerator, () => { choose('LINUX'); press(/^Reverse shell/) }, '/dev/tcp/{CALLBACK_HOST}'],
  ['HPP', HTTPParameterPollutionGenerator, () => { press('HTTP Header Injection'); press(/^Host Header/) }, '{CALLBACK_HOST}'],
  ['LDAP', LDAPInjectionGenerator, () => { choose('INFORMATION_DISCLOSURE'); press(/^Password attribute/) }, 'userPassword'],
  ['Path', PathTraversalGenerator, () => { choose('LINUX'); press(/^\/etc\/shadow/) }, '/etc/shadow'],
  ['Shell', ReverseShellGenerator, () => { press(/^Bash/); press(/^Bash TCP/) }, '{LHOST}'],
]

describe('payload pages', () => {
  it.each(PAGES)('%s shows the notice at once, warns beside a risky payload, and copies only the payload', async (_, Page, open, part) => {
    const { container } = render(<Page />)
    // No screen to click through first.
    expect(screen.getByRole('note', { name: 'Authorized use only' }).textContent).toContain('written permission')
    open()
    const warning = container.querySelector('.payload-warning')
    expect(warning?.textContent).toMatch(/^Warning: \S/)
    press(/^\s*Copy Payload/)
    await vi.waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    const copied = writeText.mock.calls[0][0]
    expect(copied).toContain(part)
    expect(copied).not.toContain('Warning')
    expect(container.textContent).not.toContain('attacker.com')
  })

  it.each([PAGES[0], PAGES[7], PAGES[8]])('%s puts your address into the open payload as you type it', (_, Page, open) => {
    const { container } = render(<Page />)
    open()
    fireEvent.change(screen.getByLabelText('Your callback address'), { target: { value: 'cb.example' } })
    const shown = [...container.querySelectorAll('.output, .hpp-code-display')].map((el) => el.textContent).join('\n')
    expect(shown).toContain('cb.example')
    expect(shown).not.toContain('{CALLBACK_HOST}')
  })
})
