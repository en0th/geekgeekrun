const { createHash } = require('node:crypto')

/**
 * Mask an LLM API secret into a safe persisted/displayable value.
 * Preserves local `ollama`, keeps first/last 4 chars for >= 8 chars, otherwise `***`.
 */
function maskApiSecret(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return ''
  }
  const trimmed = text.trim()
  if (trimmed === 'ollama') {
    return 'ollama'
  }
  if (trimmed.length >= 8) {
    return `${trimmed.slice(0, 4)}***${trimmed.slice(-4)}`
  }
  return '***'
}

/**
 * Stable SHA-256 identity key for `(providerCompleteApiUrl, providerApiSecret, model)`.
 * Computes from the raw secret before masking so distinct keys on the same endpoint remain distinguishable.
 */
function getModelHashId(providerCompleteApiUrl, providerApiSecret, model) {
  return createHash('sha256')
    .update(`${providerCompleteApiUrl ?? ''}${providerApiSecret ?? ''}${model ?? ''}`, 'utf8')
    .digest('hex')
}

module.exports = {
  maskApiSecret,
  getModelHashId
}
