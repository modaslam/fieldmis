import { describe, expect, it } from 'vitest'
import { queryClientFor } from './queryClient'

describe('query cache per user', () => {
  it('keeps the same client while the same user is signed in', () => {
    expect(queryClientFor('user-a')).toBe(queryClientFor('user-a'))
  })

  it('gives the next user an empty cache and clears the last user\'s', () => {
    const a = queryClientFor('user-a')
    a.setQueryData(['watch', 'balances', '', ''], [{ qty: 5 }])

    const b = queryClientFor('user-b')
    expect(b).not.toBe(a)
    expect(b.getQueryData(['watch', 'balances', '', ''])).toBeUndefined()
    expect(a.getQueryData(['watch', 'balances', '', ''])).toBeUndefined()
  })

  it('signing out drops the cache too', () => {
    const a = queryClientFor('user-a')
    a.setQueryData(['alerts', '', ''], [{ id: 'x' }])
    const none = queryClientFor(null)
    expect(none.getQueryData(['alerts', '', ''])).toBeUndefined()
    expect(a.getQueryData(['alerts', '', ''])).toBeUndefined()
  })
})
