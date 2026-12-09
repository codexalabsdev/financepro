import assert from 'node:assert/strict'
import test from 'node:test'
import { getErrorMessage, isMissingDatabaseObject } from '@/lib/supabase/errors'

test('preserves useful messages from Supabase error objects', () => {
  const error = { code: '42P01', message: 'relation public.employees does not exist' }
  assert.equal(getErrorMessage(error, 'fallback'), error.message)
  assert.equal(isMissingDatabaseObject(error), true)
  assert.equal(isMissingDatabaseObject({ code: '42501', message: 'permission denied' }), false)
})
