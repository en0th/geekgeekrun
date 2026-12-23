import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const { maskApiSecret, getModelHashId } = require('../api-secret.cjs')

test('maskApiSecret masks real keys, keeps ollama and handles short or empty strings', () => {
  assert.equal(maskApiSecret(''), '')
  assert.equal(maskApiSecret('   '), '')
  assert.equal(maskApiSecret(null), '')
  assert.equal(maskApiSecret('ollama'), 'ollama')
  assert.equal(maskApiSecret('  ollama  '), 'ollama')
  assert.equal(maskApiSecret('short'), '***')
  assert.equal(maskApiSecret('1234567'), '***')
  assert.equal(maskApiSecret('12345678'), '1234***5678')
  assert.equal(maskApiSecret('sk-1234567890abcdef'), 'sk-1***cdef')
  // Masking an already-masked key remains masked and never leaks characters
  assert.equal(maskApiSecret('sk-1***cdef'), 'sk-1***cdef')
})

test('getModelHashId produces stable SHA-256 hex that distinguishes raw secrets with identical masks', () => {
  const h1 = getModelHashId('https://api.deepseek.com/v1', 'sk-1AAAA9999cdef', 'deepseek-chat')
  const h2 = getModelHashId('https://api.deepseek.com/v1', 'sk-1BBBB8888cdef', 'deepseek-chat')
  const h1Again = getModelHashId('https://api.deepseek.com/v1', 'sk-1AAAA9999cdef', 'deepseek-chat')
  const hDiffModel = getModelHashId('https://api.deepseek.com/v1', 'sk-1AAAA9999cdef', 'deepseek-reasoner')

  assert.match(h1, /^[a-f0-9]{64}$/)
  assert.equal(h1, h1Again)
  assert.notEqual(h1, h2)
  assert.notEqual(h1, hDiffModel)
})
