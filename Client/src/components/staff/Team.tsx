'use client'

import Link from 'next/link'
import { useCallback, useEffect, useState } from 'react'
import Dialog, { DialogFooter } from '@/components/ui/Dialog'
import Field from '@/components/ui/Field'
import Notice from '@/components/ui/Notice'
import { Pill } from '@/components/ui/StatusPill'
import { date } from '@/lib/format'
import { RequestError, staffSend } from '@/lib/request'
import type { StaffListResponse, StaffMember, StaffRole } from '@/lib/types'
import { useSession } from './StaffShell'
import { useAction } from './useAction'

type StatusFilter = 'active' | 'disabled' | 'all'

const ROLE_OPTIONS: { value: StaffRole; label: string; hint: string }[] = [
  { value: 'OPERATIONS', label: 'Operations', hint: 'Bookings, quotes, callbacks, and fleet.' },
  { value: 'FINANCE', label: 'Finance', hint: 'Bookings, payments, refunds, and finance reports.' },
  { value: 'ADMIN', label: 'Admin', hint: 'Full access, including team management.' },
]

const ROLE_LABEL: Record<StaffRole, string> = {
  OPERATIONS: 'Operations',
  FINANCE: 'Finance',
  ADMIN: 'Admin',
}

const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
const LOWER = 'abcdefghijkmnopqrstuvwxyz'
const DIGITS = '23456789'
const SYMBOLS = '!@#$%&*-_'
const ALL_CHARS = UPPER + LOWER + DIGITS + SYMBOLS

function randomChar(alphabet: string): string {
  const limit = 256 - (256 % alphabet.length)
  const buf = new Uint8Array(1)
  let value = limit
  while (value >= limit) {
    window.crypto.getRandomValues(buf)
    value = buf[0]
  }
  return alphabet[value % alphabet.length]
}

function generateTempPassword(length = 16): string {
  const chars = [randomChar(UPPER), randomChar(LOWER), randomChar(DIGITS), randomChar(SYMBOLS)]
  while (chars.length < length) chars.push(randomChar(ALL_CHARS))
  const buf = new Uint32Array(chars.length)
  window.crypto.getRandomValues(buf)
  for (let i = chars.length - 1; i > 0; i--) {
    const j = buf[i] % (i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

function PasswordInput({
  value,
  onChange,
  error,
  hint,
  label = 'Password',
  autoComplete = 'new-password',
}: {
  value: string
  onChange: (next: string) => void
  error?: string
  hint: string
  label?: string
  autoComplete?: string
}) {
  const [visible, setVisible] = useState(false)
  const [copied, setCopied] = useState(false)

  async function copyPassword() {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setCopied(false)
    }
  }

  return (
    <div className="space-y-2">
      <Field label={label} hint={hint} error={error}>
        <input
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => {
            setCopied(false)
            onChange(e.target.value)
          }}
          autoComplete={autoComplete}
          spellCheck={false}
          placeholder="At least 10 characters"
          className="font-mono text-[0.9375rem]"
        />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setVisible((v) => !v)} className="btn btn-plain btn-sm">
          {visible ? 'Hide' : 'Show'}
        </button>
        <button
          type="button"
          onClick={() => {
            onChange(generateTempPassword())
            setVisible(true)
            setCopied(false)
          }}
          className="btn btn-plain btn-sm"
        >
          Generate strong password
        </button>
        <button type="button" disabled={!value} onClick={() => void copyPassword()} className="btn btn-plain btn-sm">
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  )
}

function CreateStaffDialog({ onClose, onDone }: { onClose: () => void; onDone: (message: string) => Promise<void> }) {
  const { busy, run, formRef, fieldErrors, formError } = useAction()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<StaffRole>('OPERATIONS')
  const [password, setPassword] = useState('')

  const roleHint = ROLE_OPTIONS.find((r) => r.value === role)?.hint

  return (
    <Dialog variant="narrow" title="Add staff member" onClose={onClose}>
      <form
        id="create-staff-form"
        ref={formRef}
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            const created = await staffSend<StaffMember>('staff', 'POST', { name, email, role, password })
            await onDone(`Added ${created.name} (${ROLE_LABEL[created.role]}). Share the password securely.`)
          })
        }}
      >
        <Field label="Full name" error={fieldErrors.name}>
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="Jane Wanjiku" />
        </Field>
        <Field label="Email" error={fieldErrors.email}>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            placeholder="jane@company.co.ke"
          />
        </Field>
        <Field label="Role" hint={roleHint} error={fieldErrors.role}>
          <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>
            {ROLE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>{opt.label}</option>
            ))}
          </select>
        </Field>
        <PasswordInput
          label="Temporary password"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          hint="Shown only now. Copy and share it through a secure channel."
        />
        {formError && <Notice tone="error">{formError}</Notice>}
        <DialogFooter>
          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={onClose} className="btn btn-plain">Cancel</button>
            <button type="submit" form="create-staff-form" disabled={busy} className="btn btn-primary">
              {busy ? 'Creating…' : 'Create account'}
            </button>
          </div>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

function ResetPasswordDialog({
  member,
  isSelf,
  onClose,
  onDone,
}: {
  member: StaffMember
  isSelf: boolean
  onClose: () => void
  onDone: (message: string) => Promise<void>
}) {
  const { busy, run, formRef, fieldErrors, formError } = useAction()
  const [password, setPassword] = useState('')

  return (
    <Dialog
      variant="narrow"
      title={`Reset password for ${member.name}`}
      description={member.email}
      onClose={onClose}
    >
      <form
        id="reset-password-form"
        ref={formRef}
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault()
          void run(async () => {
            await staffSend<{ ok: true }>(`staff/${member.id}/reset-password`, 'POST', { password })
            await onDone(
              isSelf
                ? 'Your password was updated. You will need to sign in again.'
                : `Password reset for ${member.name}. Their existing sessions have been signed out.`,
            )
          })
        }}
      >
        <Notice tone={isSelf ? 'warning' : 'info'}>
          {isSelf
            ? 'Resetting your own password will sign out your current session immediately.'
            : 'All active sessions for this account will be signed out immediately.'}
        </Notice>
        <PasswordInput
          label="New password"
          value={password}
          onChange={setPassword}
          error={fieldErrors.password}
          hint="Shown only now. Copy and share it through a secure channel."
        />
        {formError && <Notice tone="error">{formError}</Notice>}
        <DialogFooter>
          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={onClose} className="btn btn-plain">Cancel</button>
            <button type="submit" form="reset-password-form" disabled={busy} className="btn btn-primary">
              {busy ? 'Resetting…' : 'Reset password'}
            </button>
          </div>
        </DialogFooter>
      </form>
    </Dialog>
  )
}

export default function Team() {
  const session = useSession()
  const [data, setData] = useState<StaffListResponse | null>(null)
  const [filter, setFilter] = useState<StatusFilter>('active')
  const [search, setSearch] = useState('')
  const [loadError, setLoadError] = useState('')
  const [forbidden, setForbidden] = useState(false)
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null)
  const [adding, setAdding] = useState(false)
  const [resetting, setResetting] = useState<StaffMember | null>(null)
  const [confirmDisableId, setConfirmDisableId] = useState<string | null>(null)
  const [mutatingId, setMutatingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    try {
      const res = await staffSend<StaffListResponse>('staff')
      setData(res)
      setLoadError('')
      setForbidden(false)
    } catch (e) {
      if (e instanceof RequestError && e.status === 403) {
        setForbidden(true)
        setLoadError('')
        return
      }
      setLoadError((e as Error).message)
    }
  }, [])

  useEffect(() => {
    const first = setTimeout(load, 0)
    return () => clearTimeout(first)
  }, [load])

  const patchMember = async (member: StaffMember, payload: { role?: StaffRole; active?: boolean }, successText: string) => {
    setMutatingId(member.id)
    setNotice(null)
    try {
      await staffSend<StaffMember>(`staff/${member.id}`, 'PATCH', payload)
      setConfirmDisableId(null)
      await load()
      setNotice({ tone: 'success', text: successText })
    } catch (e) {
      setNotice({ tone: 'error', text: (e as Error).message })
    } finally {
      setMutatingId(null)
    }
  }

  if (forbidden) {
    return (
      <div className="mx-auto max-w-xl py-10">
        <Notice tone="error">Team management is restricted to Admin accounts.</Notice>
        <p className="mt-4">
          <Link href="/staff" className="link font-semibold">Back to Bookings</Link>
        </p>
      </div>
    )
  }

  const items = data?.items ?? null
  const summary = data?.summary ?? null
  const activeCount = summary?.activeCount ?? 0
  const totalCount = summary?.total ?? 0
  const disabledCount = totalCount - activeCount
  const adminCount = summary?.adminCount ?? 0

  const needle = search.trim().toLowerCase()
  const visible = items
    ? items.filter((member) => {
        if (filter === 'active' && !member.active) return false
        if (filter === 'disabled' && member.active) return false
        if (!needle) return true
        return member.name.toLowerCase().includes(needle) || member.email.toLowerCase().includes(needle)
      })
    : null

  return (
    <>
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="display text-3xl">Team</h1>
          {summary && (
            <p className="tabular mt-1 text-muted">
              {activeCount} active of {totalCount} staff · {adminCount} active {adminCount === 1 ? 'admin' : 'admins'}
            </p>
          )}
        </div>
        <button type="button" onClick={() => setAdding(true)} className="btn btn-primary">
          Add staff member
        </button>
      </div>

      {items && items.length > 0 && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Account status filter" className="flex flex-wrap items-center gap-2">
            {(
              [
                ['active', 'Active', activeCount],
                ['disabled', 'Disabled', disabledCount],
                ['all', 'All', totalCount],
              ] as [StatusFilter, string, number][]
            ).map(([key, label, count]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => setFilter(key)}
                className="chip flex items-center gap-2 text-sm"
              >
                <span>{label}</span>
                <span
                  className={`tabular rounded-control px-1.5 text-xs font-bold ${
                    filter === key ? 'bg-amber text-ink' : 'bg-fog text-muted'
                  }`}
                >
                  {count}
                </span>
              </button>
            ))}
          </div>
          <div className="w-full sm:w-72">
            <label htmlFor="team-search" className="sr-only">Filter by name or email</label>
            <input
              id="team-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by name or email"
              className="field field-sm"
            />
          </div>
        </div>
      )}

      {loadError && <Notice tone="error" className="mb-5">{loadError}</Notice>}
      {notice && (
        <Notice tone={notice.tone} className="mb-5 flex items-start justify-between gap-4">
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="link shrink-0 text-sm font-semibold">
            Dismiss
          </button>
        </Notice>
      )}

      {!items && !loadError && <p role="status" className="py-10 text-muted">Loading team accounts…</p>}

      {visible && items && items.length > 0 && visible.length === 0 && (
        <div className="bg-white px-6 py-14 text-center">
          <p className="title text-lg">No matching staff accounts</p>
          <p className="mt-1 text-muted">
            {filter === 'disabled' && disabledCount === 0
              ? 'No accounts are currently disabled.'
              : 'Try another filter or clear your search.'}
          </p>
        </div>
      )}

      {visible && visible.length > 0 && (
        <div className="relative overflow-x-auto bg-white">
          <table className="data-table stack-table tabular">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Status</th>
                <th>Added</th>
                <th><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visible.map((member) => {
                const isSelf = member.id === session.id || member.email.toLowerCase() === session.email.toLowerCase()
                const isSoleActiveAdmin = member.active && member.role === 'ADMIN' && adminCount <= 1
                const isBusy = mutatingId === member.id
                const roleDisabled = isSelf || !member.active || isSoleActiveAdmin || isBusy
                const roleDisabledReason = isSelf
                  ? 'You cannot change your own role.'
                  : !member.active
                    ? 'Reactivate this account before changing its role.'
                    : isSoleActiveAdmin
                      ? 'At least one active Admin is required.'
                      : undefined
                const deactivateDisabled = isSelf || isSoleActiveAdmin || isBusy
                const deactivateReason = isSelf
                  ? 'You cannot deactivate your own account.'
                  : isSoleActiveAdmin
                    ? 'At least one active Admin is required.'
                    : undefined

                return (
                  <tr key={member.id}>
                    <td>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold">{member.name}</span>
                        {isSelf && <Pill className="border-line bg-fog text-muted">You</Pill>}
                      </div>
                    </td>
                    <td data-label="Email" className="break-all text-muted">{member.email}</td>
                    <td data-label="Role">
                      <label htmlFor={`role-${member.id}`} className="sr-only">Role for {member.name}</label>
                      <select
                        id={`role-${member.id}`}
                        value={member.role}
                        disabled={roleDisabled}
                        title={roleDisabledReason}
                        onChange={(e) => {
                          const nextRole = e.target.value as StaffRole
                          if (nextRole === member.role) return
                          void patchMember(
                            member,
                            { role: nextRole },
                            `Changed ${member.name}'s role to ${ROLE_LABEL[nextRole]}.`,
                          )
                        }}
                        className="field field-sm w-auto min-w-36 disabled:cursor-not-allowed disabled:bg-fog disabled:text-muted"
                      >
                        {ROLE_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </td>
                    <td data-label="Status">
                      {member.active ? (
                        <Pill className="border-emerald-wash bg-emerald-wash text-emerald">Active</Pill>
                      ) : (
                        <Pill className="border-line bg-fog text-muted">Disabled</Pill>
                      )}
                    </td>
                    <td data-label="Added" className="whitespace-nowrap text-muted">{date(member.createdAt)}</td>
                    <td className="full">
                      <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setResetting(member)}
                          className="btn btn-plain btn-sm whitespace-nowrap"
                        >
                          Reset password<span className="sr-only"> for {member.name}</span>
                        </button>
                        {member.active ? (
                          confirmDisableId === member.id ? (
                            <>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void patchMember(
                                    member,
                                    { active: false },
                                    `${member.name} has been deactivated and signed out.`,
                                  )
                                }
                                className="btn btn-danger btn-sm whitespace-nowrap"
                              >
                                {isBusy ? 'Saving…' : 'Confirm deactivate'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDisableId(null)}
                                className="btn btn-plain btn-sm"
                              >
                                Cancel
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              disabled={deactivateDisabled}
                              title={deactivateReason}
                              onClick={() => setConfirmDisableId(member.id)}
                              className="btn btn-plain btn-sm whitespace-nowrap"
                            >
                              Deactivate<span className="sr-only"> {member.name}</span>
                            </button>
                          )
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() =>
                              void patchMember(
                                member,
                                { active: true },
                                `${member.name} has been reactivated.`,
                              )
                            }
                            className="btn btn-plain btn-sm whitespace-nowrap"
                          >
                            {isBusy ? 'Saving…' : 'Reactivate'}
                            <span className="sr-only"> {member.name}</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {adding && (
        <CreateStaffDialog
          onClose={() => setAdding(false)}
          onDone={async (message) => {
            setAdding(false)
            setFilter('active')
            await load()
            setNotice({ tone: 'success', text: message })
          }}
        />
      )}

      {resetting && (
        <ResetPasswordDialog
          member={resetting}
          isSelf={resetting.id === session.id || resetting.email.toLowerCase() === session.email.toLowerCase()}
          onClose={() => setResetting(null)}
          onDone={async (message) => {
            setResetting(null)
            await load()
            setNotice({ tone: 'success', text: message })
          }}
        />
      )}
    </>
  )
}
